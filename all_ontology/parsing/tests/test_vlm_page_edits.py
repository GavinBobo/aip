# SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES.
# All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The block edits a vision-model page reading becomes."""

from __future__ import annotations

from all_ontology.server.parsing.router import _vlm_page_edits


def test_the_reading_replaces_the_page_and_clears_the_other_blocks() -> None:
    blocks = [
        {"idx": 2, "type": "Table", "format": "html", "content": "<table></table>"},
        {"idx": 0, "type": "Title", "format": "text", "content": "Old title"},
        {"idx": 1, "type": "Text", "format": "text", "content": "Old body"},
    ]

    edits = _vlm_page_edits(0, blocks, "# New reading\n\nBody.")

    assert edits == [
        {
            "page": 0,
            "idx": 0,
            "content": "# New reading\n\nBody.",
            "format": "markdown",
        },
        {"page": 0, "idx": 1, "content": "", "format": "text"},
        {"page": 0, "idx": 2, "content": "", "format": "html"},
    ]


def test_a_page_with_one_block_gets_no_empty_edits() -> None:
    edits = _vlm_page_edits(3, [{"idx": 0, "format": "text"}], "reading")

    assert edits == [{"page": 3, "idx": 0, "content": "reading", "format": "markdown"}]
