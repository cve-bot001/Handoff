"""把 Playwright 录的 webm 转成 mp4（H.264 / AAC 兜底），并打印时长。
跑法：python tools/_mkvideo.py
"""
import os
import subprocess
import sys

def _ffmpeg():
    """Playwright 自带的是精简版（没有 libx264/preset），优先用 imageio-ffmpeg 的完整版。"""
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if os.path.isfile(exe):
            return exe
    except Exception:
        pass
    return r"C:/Users/c/AppData/Local/ms-playwright/ffmpeg-1013/ffmpeg-win64.exe"


FF = _ffmpeg()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VID = os.path.join(ROOT, "artifacts/video")

PAIRS = [
    ("同窗集-功能演示-桌面.webm", "同窗集-功能演示-桌面.mp4"),
    ("同窗集-功能演示-手机.webm", "同窗集-功能演示-手机.mp4"),
]


def probe(path):
    r = subprocess.run([FF, "-i", path], capture_output=True, text=True, errors="replace")
    dur = ""
    for line in r.stderr.splitlines():
        if "Duration" in line:
            dur = line.split("Duration:")[1].split(",")[0].strip()
    return dur


def main():
    if not os.path.isfile(FF):
        print("找不到 ffmpeg：", FF)
        return 1
    ok = 0
    for src_name, dst_name in PAIRS:
        src = os.path.join(VID, src_name)
        dst = os.path.join(VID, dst_name)
        if not os.path.isfile(src):
            print("[跳过] 没有源文件", src_name)
            continue
        cmd = [FF, "-y", "-i", src,
               "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
               "-pix_fmt", "yuv420p", "-movflags", "+faststart",
               "-an", dst]
        r = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
        if r.returncode != 0 or not os.path.isfile(dst):
            print("[失败]", src_name, r.stderr[-400:])
            continue
        ok += 1
        print("[OK]", dst_name,
              "| 时长", probe(dst),
              "|", round(os.path.getsize(dst) / 1048576, 2), "MB")
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
