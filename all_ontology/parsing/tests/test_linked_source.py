# SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES.
# All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Folder tasks read server files in place instead of copying them."""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest
from fastapi import HTTPException

from all_ontology.parsing import service, sources
from all_ontology.parsing.config.settings import settings


@pytest.fixture
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    directory = tmp_path / "uploads"
    directory.mkdir()
    monkeypatch.setattr(settings.pipeline, "upload_dir", str(directory), raising=False)
    return directory


def test_a_linked_run_points_at_the_original_without_copying(
    upload_dir: Path, tmp_path: Path
) -> None:
    source = tmp_path / "业绩" / "财报分析框架.pdf"
    source.parent.mkdir()
    source.write_bytes(b"%PDF-1.4 linked source")

    instance = service.link_instance(source, "业绩/财报分析框架.pdf")

    assert instance is not None
    assert instance.linked
    assert instance.source == source
    assert upload_dir in instance.directory.parents
    # Only the marker is stored; the document itself is not duplicated.
    assert [entry.name for entry in instance.directory.iterdir()] == [
        service.LINKED_SOURCE_FILE
    ]

    resolved = service.instance_from_id(instance.id)
    assert resolved.linked
    assert resolved.source == source
    assert service.instance_source(instance.document, instance.run).source == source


def test_deleting_a_linked_run_leaves_the_server_file_alone(
    upload_dir: Path, tmp_path: Path
) -> None:
    source = tmp_path / "report.pdf"
    source.write_bytes(b"%PDF-1.4 keep me")
    instance = service.link_instance(source, "report.pdf")
    assert instance is not None

    service.delete_instance(instance.document, instance.run)

    assert not instance.directory.exists()
    assert source.is_file()
    assert source.read_bytes() == b"%PDF-1.4 keep me"


def test_a_linked_run_survives_its_source_going_away(
    upload_dir: Path, tmp_path: Path
) -> None:
    """The run still resolves, so it can be deleted or reported as missing."""
    source = tmp_path / "moved.pdf"
    source.write_bytes(b"%PDF-1.4 gone")
    instance = service.link_instance(source, "moved.pdf")
    assert instance is not None
    source.unlink()

    assert service.instance_from_id(instance.id).source == source
    service.delete_instance(instance.document, instance.run)
    assert not instance.directory.exists()


@pytest.mark.parametrize("payload", ['{"path": "relative/report.pdf"}', "not json"])
def test_a_malformed_marker_is_an_error_not_a_file_read(
    upload_dir: Path, tmp_path: Path, payload: str
) -> None:
    source = tmp_path / "report.pdf"
    source.write_bytes(b"%PDF-1.4 x")
    instance = service.link_instance(source, "report.pdf")
    assert instance is not None
    (instance.directory / service.LINKED_SOURCE_FILE).write_text(
        payload, encoding="utf-8"
    )

    with pytest.raises(HTTPException) as caught:
        service.instance_from_id(instance.id)
    assert caught.value.status_code == 500


def test_inspect_server_file_hashes_by_streaming(tmp_path: Path) -> None:
    payload = b"%PDF-1.4 " + bytes(range(256)) * 4096
    source = tmp_path / "big.pdf"
    source.write_bytes(payload)

    inspected = sources.inspect_server_file(str(source))

    assert inspected.path == source.resolve()
    assert inspected.size == len(payload)
    assert inspected.sha256 == hashlib.sha256(payload).hexdigest()
    assert inspected.md5 == hashlib.md5(payload, usedforsecurity=False).hexdigest()
