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


def build_pipeline():
    graph = StateGraph(PaperState)

    graph.add_node("orchestrator", run_orchestrator)
    graph.add_node("researcher", run_researcher)
    graph.add_node("outline_planner", run_outline_planner)
    graph.add_node("writer", run_writer)
    graph.add_node("graph_placer", run_graph_placer)
    graph.add_node("reviewer", run_reviewer)
    graph.add_node("humanizer", run_humanizer)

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
