import redis as redis_sync
import json
from langgraph.graph import StateGraph, END
from backend.graph.state import PaperState
from backend.graph.conditions import should_revise
from backend.agents.orchestrator import run_orchestrator
from backend.agents.researcher import run_researcher
from backend.agents.outline_planner import run_outline_planner
from backend.agents.writer import run_writer
from backend.agents.graph_placer import run_graph_placer
from backend.agents.reviewer import run_reviewer
from backend.agents.humanizer import run_humanizer

AGENT_PROGRESS = {
    "orchestrator":    (5,  "Setting up paper parameters..."),
    "researcher":      (20, "Searching academic databases..."),
    "outline_planner": (35, "Planning paper structure..."),
    "writer":          (55, "Writing paper sections..."),
    "graph_placer":    (70, "Placing figures..."),
    "reviewer":        (80, "Reviewing quality..."),
    "humanizer":       (92, "Finalizing and humanizing paper..."),
}


def _pub(paper_id: str, agent: str, progress: int, message: str, event: str = "agent_update"):
    try:
        from backend.config import settings
        r = redis_sync.from_url(settings.REDIS_URL)
        payload = json.dumps({"event": event, "data": {"agent": agent, "progress": progress, "message": message}})
        r.rpush(f"paper:{paper_id}:events", payload)
        r.expire(f"paper:{paper_id}:events", 3600)
        r.close()
    except Exception:
        pass  # never crash the pipeline over a publish failure


def _wrap(agent_name: str, agent_fn):
    """Wrap an agent function to publish progress before it runs."""
    async def wrapped(state: PaperState) -> dict:
        progress, message = AGENT_PROGRESS.get(agent_name, (50, f"Running {agent_name}..."))
        _pub(state["paper_id"], agent_name, progress, message)
        return await agent_fn(state)
    wrapped.__name__ = agent_name
    return wrapped


def build_pipeline():
    graph = StateGraph(PaperState)

    graph.add_node("orchestrator",    _wrap("orchestrator",    run_orchestrator))
    graph.add_node("researcher",      _wrap("researcher",      run_researcher))
    graph.add_node("outline_planner", _wrap("outline_planner", run_outline_planner))
    graph.add_node("writer",          _wrap("writer",          run_writer))
    graph.add_node("graph_placer",    _wrap("graph_placer",    run_graph_placer))
    graph.add_node("reviewer",        _wrap("reviewer",        run_reviewer))
    graph.add_node("humanizer",       _wrap("humanizer",       run_humanizer))

    graph.set_entry_point("orchestrator")
    graph.add_edge("orchestrator", "researcher")
    graph.add_edge("researcher", "outline_planner")
    graph.add_edge("outline_planner", "writer")
    graph.add_edge("writer", "graph_placer")
    graph.add_edge("graph_placer", "reviewer")

    graph.add_conditional_edges(
        "reviewer",
        should_revise,
        {"revise": "writer", "proceed": "humanizer"},
    )

    graph.add_edge("humanizer", END)

    return graph.compile()


compiled_pipeline = build_pipeline()
