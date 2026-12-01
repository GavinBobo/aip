# SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES.
# All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The VLM task engine: one image in, one Markdown page out."""

from __future__ import annotations

import asyncio

import cv2
import numpy as np
import pytest
from fastapi import HTTPException

from all_ontology.parsing import service


def _png(width: int = 4, height: int = 3) -> bytes:
    image = np.zeros((height, width, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".png", image)
    assert ok
    return encoded.tobytes()


def test_a_vlm_run_is_one_markdown_page(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: dict[str, object] = {}

    async def fake_describe(prompt: str, image, *, max_tokens=None, model_options=None):
        seen["prompt"] = prompt
        seen["max_tokens"] = max_tokens
        seen["shape"] = tuple(image.shape)
        return "# Reading\n\nBody."

    monkeypatch.setattr(service.model_client, "describe_image", fake_describe)

    result = asyncio.run(
        service.parse_vlm_now(
            _png(),
            "scan.png",
            prompt="Read it.",
            max_tokens=2048,
            extra_metadata={"run_id": "run-1"},
        )
    )

    assert seen == {"prompt": "Read it.", "max_tokens": 2048, "shape": (3, 4, 3)}
    assert result["outputs"]["markdown"] == "# Reading\n\nBody."
    page = result["outputs"]["json"]["pages"][0]
    assert page["page_size"] == {"w": 4, "h": 3}
    assert page["blocks"] == [
        {
            "idx": 0,
            "type": "Text",
            "bbox": [0.0, 0.0, 4.0, 3.0],
            "content": "# Reading\n\nBody.",
            "format": "markdown",
        }
    ]
    assert result["metadata"]["engine"] == service.VLM_ENGINE
    assert result["metadata"]["page_num"] == 1
    assert result["metadata"]["run_id"] == "run-1"


def test_a_non_image_is_rejected() -> None:
    with pytest.raises(HTTPException) as caught:
        asyncio.run(
            service.parse_vlm_now(b"%PDF-1.4 not an image", "scan.pdf", prompt="Read")
        )
    assert caught.value.status_code == 422


def test_an_empty_reading_is_an_error(monkeypatch: pytest.MonkeyPatch) -> None:
    async def empty(prompt: str, image, *, max_tokens=None, model_options=None):
        return "   "

    monkeypatch.setattr(service.model_client, "describe_image", empty)

    with pytest.raises(HTTPException) as caught:
        asyncio.run(service.parse_vlm_now(_png(), "scan.png", prompt="Read"))
    assert caught.value.status_code == 502
