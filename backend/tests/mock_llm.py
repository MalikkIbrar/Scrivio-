"""Reusable mock fixtures and helpers for LLM calls."""
from unittest.mock import MagicMock, AsyncMock


def make_groq_response(content: str = "Mock LLM response.") -> MagicMock:
    m = MagicMock()
    m.content = content
    return m


def make_deepseek_response(json_str: str) -> MagicMock:
    resp = MagicMock()
    resp.choices = [MagicMock()]
    resp.choices[0].message.content = json_str
    return resp


APPROVED_REVIEW = make_deepseek_response(
    '{"score": 82, "academic_tone": 17, "logic_flow": 16, "citation_density": 17, '
    '"completeness": 16, "argument_strength": 16, "approved": true, "issues": []}'
)

REJECTED_REVIEW = make_deepseek_response(
    '{"score": 55, "academic_tone": 11, "logic_flow": 11, "citation_density": 11, '
    '"completeness": 11, "argument_strength": 11, "approved": false, '
    '"issues": [{"section": "Introduction", "problem": "Too informal", '
    '"suggested_fix": "Use more formal academic language"}]}'
)

OUTLINE_RESPONSE = make_groq_response(
    '[{"section_title": "Introduction", "section_type": "intro", "target_words": 500, '
    '"key_points": ["background", "motivation"], "citations_to_use": []},'
    '{"section_title": "Methodology", "section_type": "methods", "target_words": 800, '
    '"key_points": ["approach", "data"], "citations_to_use": []},'
    '{"section_title": "Conclusion", "section_type": "conclusion", "target_words": 400, '
    '"key_points": ["summary", "future work"], "citations_to_use": []}]'
)

SECTION_CONTENT = make_groq_response(
    "This section presents a comprehensive analysis of the topic. "
    "Prior work by Smith et al. (2020) established foundational concepts. "
    "Our approach builds upon these foundations to advance the field. "
    "The methodology employed here follows established academic conventions. "
    "Results demonstrate significant improvements over baseline approaches."
)

HUMANIZER_RESPONSE = make_groq_response(
    "# Introduction\n\nThis paper presents a comprehensive analysis. "
    "The field has seen remarkable progress in recent years. "
    "We build upon prior work to advance understanding.\n\n"
    "# Methodology\n\nOur approach employs rigorous methods. "
    "Data collection followed established protocols.\n\n"
    "# Conclusion\n\nThis work demonstrates significant contributions. "
    "Future research should explore additional dimensions."
)

SAMPLE_CITATIONS = [
    {
        "title": "Attention Is All You Need",
        "authors": ["Vaswani, A.", "Shazeer, N."],
        "year": "2017",
        "doi": "10.48550/arXiv.1706.03762",
        "url": "https://arxiv.org/abs/1706.03762",
        "source": "semantic_scholar",
    },
    {
        "title": "BERT: Pre-training of Deep Bidirectional Transformers",
        "authors": ["Devlin, J.", "Chang, M."],
        "year": "2019",
        "doi": "10.48550/arXiv.1810.04805",
        "url": "https://arxiv.org/abs/1810.04805",
        "source": "semantic_scholar",
    },
]

MOCK_RESEARCH_FINDINGS = {
    "sources": [
        {
            "title": "Attention Is All You Need",
            "authors": ["Vaswani, A.", "Shazeer, N."],
            "year": "2017",
            "abstract": "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.",
            "doi": "10.48550/arXiv.1706.03762",
            "url": "https://arxiv.org/abs/1706.03762",
            "source": "semantic_scholar",
        },
        {
            "title": "BERT: Pre-training of Deep Bidirectional Transformers",
            "authors": ["Devlin, J.", "Chang, M."],
            "year": "2019",
            "abstract": "We introduce a new language representation model called BERT.",
            "doi": "10.48550/arXiv.1810.04805",
            "url": "https://arxiv.org/abs/1810.04805",
            "source": "arxiv",
        },
        {
            "title": "GPT-4 Technical Report",
            "authors": ["OpenAI"],
            "year": "2023",
            "abstract": "We report the development of GPT-4, a large multimodal model.",
            "doi": "",
            "url": "https://arxiv.org/abs/2303.08774",
            "source": "arxiv",
        },
        {
            "title": "Language Models are Few-Shot Learners",
            "authors": ["Brown, T.", "Mann, B."],
            "year": "2020",
            "abstract": "We demonstrate that scaling language models greatly improves task-agnostic performance.",
            "doi": "10.48550/arXiv.2005.14165",
            "url": "https://arxiv.org/abs/2005.14165",
            "source": "crossref",
        },
    ],
    "summary": (
        "Transformer architectures have fundamentally reshaped natural language processing. "
        "The seminal work by Vaswani et al. (2017) introduced the self-attention mechanism, "
        "enabling parallelizable sequence modeling without recurrence. "
        "Subsequent models such as BERT and GPT-4 demonstrated that pre-training on large corpora "
        "followed by fine-tuning yields state-of-the-art results across diverse NLP benchmarks. "
        "Few-shot learning capabilities have further reduced the need for task-specific labeled data."
    ),
}

MOCK_OUTLINE = [
    {
        "section_title": "Abstract",
        "section_type": "abstract",
        "target_words": 250,
        "key_points": ["overview", "contributions", "results"],
        "citations_to_use": [],
    },
    {
        "section_title": "Introduction",
        "section_type": "introduction",
        "target_words": 600,
        "key_points": ["background", "motivation", "research gap"],
        "citations_to_use": ["Attention Is All You Need"],
    },
    {
        "section_title": "Literature Review",
        "section_type": "literature_review",
        "target_words": 800,
        "key_points": ["prior work", "transformer variants", "benchmarks"],
        "citations_to_use": ["BERT: Pre-training of Deep Bidirectional Transformers", "GPT-4 Technical Report"],
    },
    {
        "section_title": "Methodology",
        "section_type": "methodology",
        "target_words": 700,
        "key_points": ["approach", "data", "evaluation"],
        "citations_to_use": [],
    },
    {
        "section_title": "Conclusion",
        "section_type": "conclusion",
        "target_words": 400,
        "key_points": ["summary", "limitations", "future work"],
        "citations_to_use": [],
    },
    {
        "section_title": "References",
        "section_type": "references",
        "target_words": 0,
        "key_points": [],
        "citations_to_use": [],
    },
]

MOCK_FINAL_PAPER = """## Abstract

This paper examines transformer architectures and their impact on natural language processing.
We survey key developments from the original attention mechanism to modern large language models.
Results demonstrate consistent improvements in benchmark performance across diverse NLP tasks.

---

## Introduction

The introduction of the transformer architecture by Vaswani et al. (2017) marked a paradigm shift
in sequence modeling. Prior approaches relied on recurrent neural networks, which suffered from
sequential computation bottlenecks. The self-attention mechanism enabled full parallelization
and captured long-range dependencies more effectively.

---

## Literature Review

BERT (Devlin et al., 2019) demonstrated that bidirectional pre-training yields superior
representations for downstream tasks. GPT-4 (OpenAI, 2023) extended this to multimodal inputs.
Brown et al. (2020) showed that few-shot learning emerges at sufficient scale.

---

## Methodology

We conducted a systematic review of transformer-based architectures published between 2017 and 2024.
Papers were sourced from Semantic Scholar, ArXiv, CrossRef, and PubMed.
Inclusion criteria required empirical evaluation on standard NLP benchmarks.

---

## Conclusion

Transformer architectures have become the dominant paradigm in NLP. Future work should address
computational efficiency and interpretability. The field continues to advance rapidly.

---

## References

[1] Vaswani, A., Shazeer, N. (2017). Attention Is All You Need. DOI: 10.48550/arXiv.1706.03762
[2] Devlin, J., Chang, M. (2019). BERT: Pre-training of Deep Bidirectional Transformers. DOI: 10.48550/arXiv.1810.04805
[3] OpenAI (2023). GPT-4 Technical Report. https://arxiv.org/abs/2303.08774
[4] Brown, T., Mann, B. (2020). Language Models are Few-Shot Learners. DOI: 10.48550/arXiv.2005.14165
"""

SAMPLE_RESULT_JSON = {
    "final_paper": "# Introduction\n\nThis is the final paper content.\n\n# Conclusion\n\nFinal thoughts.",
    "citations": SAMPLE_CITATIONS,
    "figures": [],
    "sections": [
        {"title": "Introduction", "content": "This is the introduction section content."},
        {"title": "Conclusion", "content": "This is the conclusion section content."},
    ],
    "errors": [],
    "revision_count": 0,
}
