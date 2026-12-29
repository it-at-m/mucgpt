from collections.abc import Callable
from dataclasses import dataclass

from agent.tools.spec import ToolMetadata


@dataclass(frozen=True)
class SkillTool:
    """A tool-picker entry that only injects a prompt into the request.

    Skills are listed in /v1/tools like tools (same localized metadata), but
    they are never handed to the model as callable tools: enabling one makes
    ContextMiddleware insert its prompt after the system prompt.
    """

    id: str
    metadata: ToolMetadata
    prompt_name: str
    prompt_folder: str = "skills"
    # Mirrors LocalTool.mcp_group so /v1/tools can report both kinds uniformly.
    mcp_group: str | None = None
    is_configured: Callable[[], bool] = lambda: True

    def display(self, lang: str) -> dict[str, str]:
        return self.metadata.get(lang) or self.metadata["english"]


BRAINSTORMING_METADATA = {
    "deutsch": {
        "name": "Brainstorming",
        "description": "Erstellt oder verbessert eine detaillierte Mindmap zu einem Thema im Markdown-Format, basierend auf Nutzer-Feedback.",
    },
    "english": {
        "name": "Brainstorming",
        "description": "Generates or refines a detailed mind map for a given topic in markdown format based on user feedback.",
    },
    "français": {
        "name": "Remue-méninges",
        "description": "Génère ou améliore une carte mentale détaillée pour un sujet donné au format markdown selon les commentaires de l'utilisateur.",
    },
    "bairisch": {
        "name": "Brainstorming",
        "description": "Macht a genaue Mindmap zu am Thema im Markdown-Format oder verbessert eine, wenn da Nutzer Feedback gibt.",
    },
    "ukrainisch": {
        "name": "Мозковий штурм",
        "description": "Створює або вдосконалює детальну ментальну карту для заданої теми у форматі markdown на основі відгуків користувачів.",
    },
}

BRAINSTORMING_SKILL = SkillTool(
    id="Brainstorming",
    metadata=BRAINSTORMING_METADATA,
    prompt_name="brainstorming",
)

SKILL_TOOLS: list[SkillTool] = [BRAINSTORMING_SKILL]
