"""Tests for file and folder automation tools."""

from pathlib import Path

from skydesk.tools.files import (
    copy_or_move_file,
    delete_path,
    edit_file,
    list_folder,
    read_file,
    search_files,
    write_file,
)


def test_file_lifecycle(tmp_path: Path) -> None:
    note = tmp_path / "notes" / "todo.txt"
    w = write_file(str(note), "Buy milk\nCall Rahul\n")
    assert w["ok"] is True
    assert note.exists()

    listed = list_folder(str(tmp_path / "notes"))
    assert listed["ok"] is True
    assert listed["count"] == 1

    found = search_files("todo", root=str(tmp_path))
    assert found["ok"] is True
    assert str(note.resolve()) in found["matches"]

    edited = edit_file(str(note), "Buy milk", "Buy coffee")
    assert edited["ok"] is True
    assert edited["replacements"] == 1

    content = read_file(str(note))
    assert "Buy coffee" in content["content"]

    copied = tmp_path / "notes" / "todo_copy.txt"
    c = copy_or_move_file(str(note), str(copied), move=False)
    assert c["ok"] is True
    assert copied.exists()

    d = delete_path(str(copied))
    assert d["ok"] is True
    assert not copied.exists()


def test_edit_file_ambiguous_fails_safely(tmp_path: Path) -> None:
    p = tmp_path / "dup.txt"
    p.write_text("foo\nfoo\n", encoding="utf-8")
    res = edit_file(str(p), "foo", "bar", replace_all=False)
    assert res["ok"] is False
    assert "2 times" in res["error"]

    res_all = edit_file(str(p), "foo", "bar", replace_all=True)
    assert res_all["ok"] is True
    assert p.read_text(encoding="utf-8") == "bar\nbar\n"
