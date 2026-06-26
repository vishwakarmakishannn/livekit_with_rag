import asyncio
import logging
import json
import os
from dotenv import load_dotenv

from livekit.agents import AutoSubscribe, JobContext, WorkerOptions, cli, llm
from livekit.agents.voice import Agent, AgentSession
from livekit.plugins import deepgram, google
from tavily import TavilyClient

import uuid
from app.services.memory import (
    save_conversation_message as save_message,
    load_memory_bundle,
    build_memory_messages,
    build_turn_memory_context,
)
from app.prompts import load_system_prompt

load_dotenv()

logger = logging.getLogger("livekit-agent")

# save_message is now imported from app.services.memory

class AssistantFnc:
    def __init__(self, room, user_id=None):
        self.room = room
        self.room_name = room.name
        self.user_id = user_id
        self.tavily_api_key = os.getenv("TAVILY_API_KEY")
        self.tavily_client = TavilyClient(api_key=self.tavily_api_key) if self.tavily_api_key else None

    async def _publish_tool_call(self, tool_data: dict) -> None:
        payload = json.dumps({
            "id": str(uuid.uuid4()),
            "text": json.dumps(tool_data),
        })
        try:
            res = self.room.local_participant.publish_data(payload, topic="tool_call")
            if asyncio.iscoroutine(res):
                await res
        except Exception as e:
            logger.error(f"Failed to publish tool call data: {e}")

    async def _publish_and_save_tool_call(self, tool_data: dict) -> None:
        await self._publish_tool_call(tool_data)
        asyncio.create_task(save_message(self.room_name, "tool_call", json.dumps(tool_data)))

    @llm.function_tool(description="Search the web for information")
    async def web_search(self, query: str) -> str:
        logger.info(f"Web search tool called with query: {query}")

        if not self.tavily_client:
            error_msg = "Search failed: TAVILY_API_KEY is not configured"
            tool_data = {
                "function": "tavily_search",
                "query": query,
                "error": error_msg,
            }
            await self._publish_and_save_tool_call(tool_data)
            return error_msg

        try:
            search_result = await asyncio.to_thread(self.tavily_client.search, query)
            response_json = json.dumps(search_result)
            
            tool_data = {
                "function": "tavily_search",
                "query": query,
                "response": search_result
            }
            await self._publish_and_save_tool_call(tool_data)
            
            return response_json
        except Exception as e:
            error_msg = f"Search failed: {str(e)}"
            logger.error(error_msg)
            
            tool_data = {
                "function": "tavily_search",
                "query": query,
                "error": error_msg
            }
            await self._publish_and_save_tool_call(tool_data)
            return error_msg

    @llm.function_tool(description="Search the user's uploaded documents (PDFs, files) and saved links for context. Use this whenever the user asks about their files, documents, or uploaded content.")
    async def search_uploaded_files(self, query: str) -> str:
        logger.info(f"RAG search tool called with query: {query}")
        if not self.user_id:
            return "Error: User ID not found, cannot access files."
            
        from app.services.rag import build_rag_context_with_payload
        rag_ctx, rag_payload = await build_rag_context_with_payload(self.user_id, query)
        
        if rag_payload:
            tool_data_payload = {
                "function": "rag_retrieval",
                "query": query,
                "response": rag_payload
            }
            await self._publish_and_save_tool_call(tool_data_payload)
                
        if rag_ctx:
            return rag_ctx
        return "No relevant information found in the uploaded files."

class FullTextLLMStream:
    def __init__(self, inner_stream, room):
        self.inner_stream = inner_stream
        self.room = room
        self.full_text = ""
        self.message_id = str(uuid.uuid4())

    def __getattr__(self, name):
        return getattr(self.inner_stream, name)

    async def __aenter__(self):
        await self.inner_stream.__aenter__()
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return await self.inner_stream.__aexit__(exc_type, exc, tb)

    def __aiter__(self):
        return self

    async def __anext__(self):
        try:
            chunk = await self.inner_stream.__anext__()
            if chunk.delta and chunk.delta.content:
                delta = chunk.delta.content
                if isinstance(delta, str) and delta:
                    self.full_text += delta
                    payload = json.dumps({
                        "id": self.message_id,
                        "text": self.full_text,
                        "final": False
                    })
                    try:
                        res = self.room.local_participant.publish_data(payload, topic="llm_stream")
                        if asyncio.iscoroutine(res):
                            await res
                    except Exception as e:
                        logger.error(f"Error publishing data: {e}")
            return chunk
        except StopAsyncIteration:
            if self.full_text.strip():
                payload = json.dumps({
                    "id": self.message_id,
                    "text": self.full_text,
                    "final": True
                })
                try:
                    res = self.room.local_participant.publish_data(payload, topic="llm_stream")
                    if asyncio.iscoroutine(res):
                        await res
                except Exception as e:
                    logger.error(f"Error publishing final response: {e}")
                asyncio.create_task(save_message(self.room.name, 'ai', self.full_text))
            raise

class FullTextLLMWrapper(llm.LLM):
    def __init__(self, inner_llm, room):
        self.inner = inner_llm
        self.room = room
        super().__init__()

    def chat(self, *args, **kwargs):
        stream = self.inner.chat(*args, **kwargs)
        return FullTextLLMStream(stream, self.room)

async def entrypoint(ctx: JobContext):
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)

    try:
        conv_id = int(ctx.room.name)
    except ValueError:
        conv_id = None

    memory_bundle = None
    if conv_id:
        memory_bundle = await load_memory_bundle(conv_id)
        
    memory_messages = build_memory_messages(memory_bundle)
    user_id = memory_bundle.user.id if memory_bundle else None

    chat_ctx = llm.ChatContext()
    chat_ctx.add_message(content=load_system_prompt(), role="system")
    for msg in memory_messages:
        role = "system" if msg["role"] == "developer" else msg["role"]
        chat_ctx.add_message(content=msg["content"], role=role)

    fnc_ctx = AssistantFnc(ctx.room, user_id=user_id)
    agent = Agent(
        instructions="",
        chat_ctx=chat_ctx,
        tools=[fnc_ctx.web_search, fnc_ctx.search_uploaded_files]
    )

    session = AgentSession(
        stt=deepgram.STT(),
        llm=FullTextLLMWrapper(google.LLM(model="gemini-3.1-flash-lite"), ctx.room),
        tts=deepgram.TTS(),
    )

    @session.on("conversation_item_added")
    def on_item_added(ev):
        item = ev.item
        if hasattr(item, "role") and hasattr(item, "content"):
            role = item.role
            content = item.content
            
            # Content could be a string or a list of Content elements
            if isinstance(content, list):
                text = " ".join([getattr(c, 'text', str(c)) for c in content])
            else:
                text = str(content)
            
            if role == "user" and text:
                asyncio.create_task(save_message(ctx.room.name, "user", text))
                
                async def handle_turn_memory():
                    if user_id:
                        # 1. Inject User Profile / Memory
                        mem_ctx = await build_turn_memory_context(user_id, text)
                        if mem_ctx:
                            agent.chat_ctx.add_message(content=mem_ctx, role="system")
                                
                asyncio.create_task(handle_turn_memory())

    await session.start(agent=agent, room=ctx.room)
    should_greet = not memory_bundle or not memory_bundle.primary_recent_messages
    if should_greet:
        await asyncio.sleep(1)

        greeting = "Hello! How can I help you today?"
        payload = json.dumps({
            "id": str(uuid.uuid4()),
            "text": greeting,
            "final": True
        })
        try:
            res = ctx.room.local_participant.publish_data(payload, topic="llm_stream")
            if asyncio.iscoroutine(res):
                await res
        except Exception as e:
            logger.error(f"Error publishing greeting: {e}")

        asyncio.create_task(save_message(ctx.room.name, 'ai', greeting))

        await session.say(greeting, allow_interruptions=True)

if __name__ == "__main__":
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint))
