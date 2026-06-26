from pathlib import Path


DEFAULT_SYSTEM_PROMPT = (
    "You are a helpful voice assistant with web search capability. "
    "If you are asked something you do not know, use your web_search tool. "
    "Keep spoken responses concise and conversational."
)


def load_system_prompt() -> str:
    prompt_path = Path(__file__).with_name("system_prompt.txt")
    try:
        prompt = prompt_path.read_text(encoding="utf-8").strip()
    except OSError:
        return DEFAULT_SYSTEM_PROMPT
    return prompt or DEFAULT_SYSTEM_PROMPT
