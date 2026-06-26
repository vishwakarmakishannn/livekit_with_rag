import asyncio
from livekit.agents import llm

class AssistantFnc:
    def __init__(self, room_name):
        self.room_name = room_name

    @llm.function_tool(description="Search the web for information")
    async def web_search(self, query: str) -> str:
        return f"result for {query} in {self.room_name}"

async def main():
    fnc = AssistantFnc("room1")
    # Actually, we can check if it's bound.
    print(fnc.web_search)
    # The actual function might be inside fnc.web_search.callable
    # But let's just see if we can do tools=[fnc.web_search]

asyncio.run(main())
