"""FFmpeg-powered video editing tools for SkyDesk."""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.platform_utils import resolve_user_path
from skydesk.safety import RiskLevel

CommandRunner = Callable[[list[str]], subprocess.CompletedProcess[str]]

ASPECT_PRESETS: dict[str, tuple[int, int]] = {
    "16:9": (1920, 1080),
    "9:16": (1080, 1920),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
    "720p": (1280, 720),
}


def _default_runner(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, check=False, capture_output=True, text=True)


def build_atempo_chain(speed: float) -> str:
    """Build valid FFmpeg atempo chain (each filter supports 0.5 to 2.0)."""
    if speed <= 0:
        raise ValueError("Speed must be greater than 0.")
    factors: list[float] = []
    remaining = speed
    while remaining > 2.0:
        factors.append(2.0)
        remaining /= 2.0
    while remaining < 0.5:
        factors.append(0.5)
        remaining /= 0.5
    factors.append(remaining)
    return ",".join(f"atempo={f:.4g}" for f in factors)


def _derive_output_path(input_path: Path, suffix: str, ext: str | None = None) -> Path:
    final_ext = ext if ext is not None else input_path.suffix
    return input_path.with_name(f"{input_path.stem}_{suffix}{final_ext}")


class VideoEditor:
    """Safe, testable wrapper around ffmpeg and ffprobe."""

    def __init__(
        self,
        runner: CommandRunner = _default_runner,
        which_fn: Callable[[str], str | None] = shutil.which,
    ) -> None:
        self.runner = runner
        self.which_fn = which_fn

    def _require_bin(self, name: str) -> str | None:
        return self.which_fn(name)

    def _run_ffmpeg(self, args: list[str], output_path: Path) -> dict[str, Any]:
        ffmpeg = self._require_bin("ffmpeg")
        if not ffmpeg:
            return {
                "ok": False,
                "error": "FFmpeg is not installed or not on PATH. On Windows, install with: winget install Gyan.FFmpeg",
            }
        cmd = [ffmpeg, "-y", *args, str(output_path)]
        completed = self.runner(cmd)
        if completed.returncode != 0:
            return {
                "ok": False,
                "error": (completed.stderr or "FFmpeg failed.")[-1000:],
                "command": cmd,
            }
        return {"ok": True, "output": str(output_path), "command": cmd}

    def probe(self, input_path: str) -> dict[str, Any]:
        src = resolve_user_path(input_path)
        if not src.exists():
            return {"ok": False, "error": f"Video file not found: {src}"}
        ffprobe = self._require_bin("ffprobe")
        if not ffprobe:
            return {
                "ok": False,
                "error": "ffprobe is not installed or not on PATH. Install FFmpeg to inspect videos.",
            }
        cmd = [
            ffprobe,
            "-v", "error",
            "-print_format", "json",
            "-show_format",
            "-show_streams",
            str(src),
        ]
        completed = self.runner(cmd)
        if completed.returncode != 0:
            return {"ok": False, "error": completed.stderr[-1000:]}
        try:
            data = json.loads(completed.stdout)
        except json.JSONDecodeError as exc:
            return {"ok": False, "error": f"Invalid ffprobe output: {exc}"}

        video_stream = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), {})
        fmt = data.get("format", {})
        return {
            "ok": True,
            "path": str(src),
            "duration_sec": float(fmt.get("duration") or 0.0),
            "size_bytes": int(fmt.get("size") or 0),
            "width": video_stream.get("width"),
            "height": video_stream.get("height"),
            "codec": video_stream.get("codec_name"),
            "fps": video_stream.get("r_frame_rate"),
        }

    def trim(
        self,
        input_path: str,
        start: str,
        end: str = "",
        output_path: str = "",
        reencode: bool = False,
    ) -> dict[str, Any]:
        src = resolve_user_path(input_path)
        if not src.exists():
            return {"ok": False, "error": f"Video file not found: {src}"}
        out = resolve_user_path(output_path) if output_path else _derive_output_path(src, "trimmed")
        args = ["-ss", start, "-i", str(src)]
        if end:
            args += ["-to", end]
        if reencode:
            args += ["-c:v", "libx264", "-c:a", "aac"]
        else:
            args += ["-c", "copy"]
        return self._run_ffmpeg(args, out)

    def resize(
        self,
        input_path: str,
        preset: str = "9:16",
        output_path: str = "",
    ) -> dict[str, Any]:
        src = resolve_user_path(input_path)
        if not src.exists():
            return {"ok": False, "error": f"Video file not found: {src}"}
        if preset not in ASPECT_PRESETS:
            return {"ok": False, "error": f"Unknown preset '{preset}'. Use one of: {list(ASPECT_PRESETS)}"}
        width, height = ASPECT_PRESETS[preset]
        out = (
            resolve_user_path(output_path)
            if output_path
            else _derive_output_path(src, preset.replace(":", "x"))
        )
        vf = (
            f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2"
        )
        args = ["-i", str(src), "-vf", vf, "-c:a", "copy"]
        return self._run_ffmpeg(args, out)

    def add_subtitles(
        self,
        input_path: str,
        srt_path: str,
        output_path: str = "",
    ) -> dict[str, Any]:
        src = resolve_user_path(input_path)
        srt = resolve_user_path(srt_path)
        if not src.exists():
            return {"ok": False, "error": f"Video file not found: {src}"}
        if not srt.exists():
            return {"ok": False, "error": f"Subtitle file not found: {srt}"}
        out = resolve_user_path(output_path) if output_path else _derive_output_path(src, "captioned")
        escaped_srt = str(srt).replace("\\", "/").replace(":", "\\:")
        args = ["-i", str(src), "-vf", f"subtitles='{escaped_srt}'", "-c:a", "copy"]
        return self._run_ffmpeg(args, out)

    def extract_audio(
        self,
        input_path: str,
        audio_format: str = "mp3",
        output_path: str = "",
    ) -> dict[str, Any]:
        src = resolve_user_path(input_path)
        if not src.exists():
            return {"ok": False, "error": f"Video file not found: {src}"}
        fmt = audio_format.lower().lstrip(".")
        out = (
            resolve_user_path(output_path)
            if output_path
            else _derive_output_path(src, "audio", ext=f".{fmt}")
        )
        args = ["-i", str(src), "-vn"]
        if fmt == "mp3":
            args += ["-acodec", "libmp3lame", "-q:a", "2"]
        elif fmt == "wav":
            args += ["-acodec", "pcm_s16le"]
        return self._run_ffmpeg(args, out)

    def change_speed(
        self,
        input_path: str,
        speed: float,
        output_path: str = "",
    ) -> dict[str, Any]:
        src = resolve_user_path(input_path)
        if not src.exists():
            return {"ok": False, "error": f"Video file not found: {src}"}
        if speed <= 0:
            return {"ok": False, "error": "Speed multiplier must be greater than 0."}
        label = str(speed).replace(".", "p")
        out = resolve_user_path(output_path) if output_path else _derive_output_path(src, f"{label}x")
        vf = f"setpts={1.0 / speed:.6f}*PTS"
        af = build_atempo_chain(speed)
        args = ["-i", str(src), "-filter:v", vf, "-filter:a", af]
        return self._run_ffmpeg(args, out)

    def concat(
        self,
        input_paths: list[str],
        output_path: str,
    ) -> dict[str, Any]:
        resolved = [resolve_user_path(p) for p in input_paths]
        if len(resolved) < 2:
            return {"ok": False, "error": "Provide at least 2 videos to concatenate."}
        missing = [str(p) for p in resolved if not p.exists()]
        if missing:
            return {"ok": False, "error": f"Missing video files: {missing}"}
        out = resolve_user_path(output_path)
        with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", delete=False, encoding="utf-8") as tmp:
            for p in resolved:
                escaped = str(p).replace("'", "'\\''")
                tmp.write(f"file '{escaped}'\n")
            list_file = Path(tmp.name)
        try:
            args = ["-f", "concat", "-safe", "0", "-i", str(list_file), "-c", "copy"]
            return self._run_ffmpeg(args, out)
        finally:
            list_file.unlink(missing_ok=True)


def register_video_tools(
    registry: ToolRegistry,
    editor: VideoEditor | None = None,
) -> VideoEditor:
    ve = editor or VideoEditor()

    registry.register(
        Tool(
            name="video_probe",
            description="Inspect video metadata (duration, resolution, codec, fps) using ffprobe.",
            parameters={
                "type": "object",
                "properties": {"input_path": {"type": "string", "description": "Path to video file."}},
                "required": ["input_path"],
            },
            handler=ve.probe,
            risk=RiskLevel.LOW,
            category="video",
        )
    )
    registry.register(
        Tool(
            name="video_trim",
            description="Trim a video between start and optional end timestamps (e.g. '00:00:05' to '00:00:30').",
            parameters={
                "type": "object",
                "properties": {
                    "input_path": {"type": "string"},
                    "start": {"type": "string", "description": "Start timestamp (HH:MM:SS or seconds)."},
                    "end": {"type": "string", "description": "Optional end timestamp."},
                    "output_path": {"type": "string"},
                    "reencode": {"type": "boolean", "description": "Re-encode for frame-accurate cuts."},
                },
                "required": ["input_path", "start"],
            },
            handler=ve.trim,
            risk=RiskLevel.MEDIUM,
            category="video",
        )
    )
    registry.register(
        Tool(
            name="video_resize",
            description="Resize or reformat video to a preset aspect ratio (16:9, 9:16 Reels/Shorts, 1:1, 4:5, 720p).",
            parameters={
                "type": "object",
                "properties": {
                    "input_path": {"type": "string"},
                    "preset": {"type": "string", "enum": list(ASPECT_PRESETS.keys())},
                    "output_path": {"type": "string"},
                },
                "required": ["input_path"],
            },
            handler=ve.resize,
            risk=RiskLevel.MEDIUM,
            category="video",
        )
    )
    registry.register(
        Tool(
            name="video_add_subtitles",
            description="Burn an SRT subtitle file into a video.",
            parameters={
                "type": "object",
                "properties": {
                    "input_path": {"type": "string"},
                    "srt_path": {"type": "string"},
                    "output_path": {"type": "string"},
                },
                "required": ["input_path", "srt_path"],
            },
            handler=ve.add_subtitles,
            risk=RiskLevel.MEDIUM,
            category="video",
        )
    )
    registry.register(
        Tool(
            name="video_extract_audio",
            description="Extract audio track from a video to mp3 or wav.",
            parameters={
                "type": "object",
                "properties": {
                    "input_path": {"type": "string"},
                    "audio_format": {"type": "string", "enum": ["mp3", "wav"]},
                    "output_path": {"type": "string"},
                },
                "required": ["input_path"],
            },
            handler=ve.extract_audio,
            risk=RiskLevel.MEDIUM,
            category="video",
        )
    )
    registry.register(
        Tool(
            name="video_change_speed",
            description="Speed up or slow down a video and its audio (e.g. 1.5, 2.0, 0.5).",
            parameters={
                "type": "object",
                "properties": {
                    "input_path": {"type": "string"},
                    "speed": {"type": "number"},
                    "output_path": {"type": "string"},
                },
                "required": ["input_path", "speed"],
            },
            handler=ve.change_speed,
            risk=RiskLevel.MEDIUM,
            category="video",
        )
    )
    registry.register(
        Tool(
            name="video_concat",
            description="Join two or more video clips into one output file.",
            parameters={
                "type": "object",
                "properties": {
                    "input_paths": {"type": "array", "items": {"type": "string"}},
                    "output_path": {"type": "string"},
                },
                "required": ["input_paths", "output_path"],
            },
            handler=ve.concat,
            risk=RiskLevel.MEDIUM,
            category="video",
        )
    )
    return ve
