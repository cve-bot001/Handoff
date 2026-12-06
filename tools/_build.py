"""把配音贴回画面：按 timeline.json 的每段起点放置旁白，合成一条音轨，再和视频合轨。

1) webm -> mp4（H.264）
2) 按 timeline 拼音轨（每段旁白放在该段画面开始后 0.25s）
3) mp4 + 音轨 -> 成片（视频流直接 copy，不二次压缩）

跑法：python tools/_build.py
"""
import json
import os
import subprocess
import sys

import numpy as np
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VID = os.path.join(ROOT, "artifacts/video")
AUD = os.path.join(VID, "audio")
MOBILE = "--mobile" in sys.argv
SUF = "手机" if MOBILE else "桌面"
SRC_WEBM = os.path.join(VID, "同窗集-功能演示-%s.webm" % SUF)
SILENT = os.path.join(VID, "_silent-%s.mp4" % SUF)
MIX = os.path.join(AUD, "mix-%s.wav" % SUF)
OUT = os.path.join(VID, "同窗集-功能演示-%s.mp4" % SUF)
TL = os.path.join(VID, "timeline-mobile.json" if MOBILE else "timeline.json")

LEAD = 0.25          # 每段旁白比画面晚一点点起，听着不抢
SR = 44100


def ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if r.returncode != 0:
        print("FFMPEG 失败：\n", " ".join(cmd)[:400], "\n", r.stderr[-800:])
        raise SystemExit(1)
    return r


def duration(path):
    r = subprocess.run([ffmpeg(), "-i", path], capture_output=True, text=True, errors="replace")
    for line in r.stderr.splitlines():
        if "Duration" in line:
            hms = line.split("Duration:")[1].split(",")[0].strip()
            h, m, s = hms.split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
    return 0.0


def main():
    if not os.path.isfile(SRC_WEBM):
        print("没有源录像：", SRC_WEBM)
        return 1

    print("① 转 mp4 …")
    run([ffmpeg(), "-y", "-i", SRC_WEBM,
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
         "-pix_fmt", "yuv420p", "-an", SILENT])
    total = duration(SILENT)
    print("   视频时长 %.2fs" % total)

    timeline = json.load(open(TL, encoding="utf-8"))
    print("② 拼音轨（%d 段）…" % len(timeline))
    n = int((total + 2) * SR)
    buf = np.zeros(n, dtype=np.float32)
    for sc in timeline:
        wav = os.path.join(AUD, sc["id"] + ".wav")
        if not os.path.isfile(wav):
            print("   缺配音，跳过", sc["id"])
            continue
        data, sr = sf.read(wav, dtype="float32")
        if data.ndim > 1:
            data = data.mean(axis=1)
        if sr != SR:
            # 简单线性重采样（配音统一 44.1k，这里只是兜底）
            idx = (np.arange(int(len(data) * SR / sr)) * sr / SR).astype(int)
            data = data[np.clip(idx, 0, len(data) - 1)]
        start = int((sc["start"] + LEAD) * SR)
        end = min(start + len(data), n)
        if start >= n:
            print("   超出视频长度，跳过", sc["id"])
            continue
        buf[start:end] += data[: end - start]
        if end - start < len(data):
            print("   ! %s 配音比画面长 %.2fs，被截断（建议加长该段 tail）"
                  % (sc["id"], (len(data) - (end - start)) / SR))

    # 峰值归一 + 首尾淡入淡出，避免爆音
    peak = float(np.max(np.abs(buf))) or 1.0
    buf = buf / peak * 0.89
    fade = int(0.25 * SR)
    buf[:fade] *= np.linspace(0, 1, fade)
    buf[-fade:] *= np.linspace(1, 0, fade)
    sf.write(MIX, buf, SR, subtype="PCM_16")
    print("   音轨 %.2fs -> %s" % (len(buf) / SR, MIX))

    print("③ 合轨 …")
    run([ffmpeg(), "-y", "-i", SILENT, "-i", MIX,
         "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
         "-shortest", "-movflags", "+faststart", OUT])
    print("完成：", OUT, "%.2f MB" % (os.path.getsize(OUT) / 1048576))
    return 0


if __name__ == "__main__":
    sys.exit(main())
