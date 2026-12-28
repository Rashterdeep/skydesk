"""Tests for FFmpeg video editor command construction and metadata probing."""

import json
import subprocess
from pathlib import Path

from skydesk.tools.video_editor import VideoEditor, build_atempo_chain


def test_atempo_chain_handles_extreme_speeds() -> None:
    assert build_atempo_chain(1.5) == "atempo=1.5"
    assert build_atempo_chain(4.0) == "atempo=2,atempo=2"
    assert build_atempo_chain(0.25) == "atempo=0.5,atempo=0.5"


def test_video_editor_builds_commands_and_handles_missing_ffmpeg(tmp_path: Path) -> None:
    video = tmp_path / "clip.mp4"
    video.write_bytes(b"fake")
    srt = tmp_path / "subs.srt"
    srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nHi\n", encoding="utf-8")

    # Missing ffmpeg gives friendly Windows install hint
    missing = VideoEditor(which_fn=lambda _name: None)
    assert "winget" in missing.trim(str(video), "00:00:01")["error"]

    recorded: list[list[str]] = []

    def fake_runner(cmd: list[str]) -> subprocess.CompletedProcess[str]:
        recorded.append(cmd)
        if "ffprobe" in cmd[0]:
            out = json.dumps(
                {
                    "format": {"duration": "12.5", "size": "1024"},
                    "streams": [{"codec_type": "video", "width": 1920, "height": 1080, "codec_name": "h264", "r_frame_rate": "30/1"}],
                }
            )
            return subprocess.CompletedProcess(cmd, 0, stdout=out, stderr="")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    editor = VideoEditor(runner=fake_runner, which_fn=lambda name: f"/usr/bin/{name}")

    probe = editor.probe(str(video))
    assert probe["ok"] is True
    assert probe["duration_sec"] == 12.5
    assert probe["width"] == 1920

    assert editor.trim(str(video), "00:00:02", "00:00:08")["ok"] is True
    assert editor.resize(str(video), "9:16")["ok"] is True
    assert editor.add_subtitles(str(video), str(srt))["ok"] is True
    assert editor.extract_audio(str(video), "mp3")["ok"] is True
    assert editor.change_speed(str(video), 2.5)["ok"] is True
    assert any("atempo=2,atempo=1.25" in part for part in recorded[-1])
