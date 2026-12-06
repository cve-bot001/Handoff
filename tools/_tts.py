"""按 scenes.json 逐场景生成中文配音，并输出每个场景的时长。

- 配音：edge-tts（微软 Edge 的免费神经语音，无需 key），默认 zh-CN-XiaoxiaoNeural
- 想换成完全离线、开源的方案，把 VOICE 改成 pyttsx3 的本地中文语音即可（音质会差一截）
- 产物：artifacts/video/audio/<id>.mp3、<id>.wav（44.1k 单声道）、artifacts/video/audio/durations.json

跑法：python tools/_tts.py [--voice zh-CN-XiaoxiaoNeural] [--rate +6%]
"""
import argparse
import asyncio
import json
import os
import subprocess
import sys

import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VID = os.path.join(ROOT, "artifacts/video")
AUD = os.path.join(VID, "audio")


def ffmpeg():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def load_scenes(mobile=False):
    name = "scenes-mobile.json" if mobile else "scenes.json"
    with open(os.path.join(VID, name), encoding="utf-8") as f:
        return json.load(f)


async def synth_all(scenes, voice, rate, mobile=False):
    import edge_tts

    os.makedirs(AUD, exist_ok=True)
    out = {}
    for sc in scenes:
        sid = sc["id"]
        mp3 = os.path.join(AUD, sid + ".mp3")
        wav = os.path.join(AUD, sid + ".wav")
        text = sc["narration"]
        # 已有成品且文本没变就跳过（重跑省钱省时）
        meta_path = os.path.join(AUD, sid + ".txt")
        if os.path.isfile(mp3) and os.path.isfile(meta_path):
            if open(meta_path, encoding="utf-8").read() == text:
                dur = float(sf.info(wav).duration)
                out[sid] = round(dur, 3)
                print("  跳过", sid, "%.2fs" % dur)
                continue

        for attempt in range(3):
            try:
                comm = edge_tts.Communicate(text, voice, rate=rate)
                await comm.save(mp3)
                break
            except Exception as e:
                if attempt == 2:
                    raise
                print("    重试", sid, type(e).__name__)
                await asyncio.sleep(1.2)

        subprocess.run([ffmpeg(), "-y", "-i", mp3, "-ac", "1", "-ar", "44100", wav],
                       capture_output=True, check=True)
        with open(meta_path, "w", encoding="utf-8") as f:
            f.write(text)
        dur = float(sf.info(wav).duration)
        out[sid] = round(dur, 3)
        print("  ok  ", sid, "%.2fs" % dur, text[:22] + "…")

    out_name = "durations-mobile.json" if mobile else "durations.json"
    with open(os.path.join(AUD, out_name), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    total = sum(out.values())
    print("配音合计 %.1f 秒（%d 段）" % (total, len(out)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", default="zh-CN-XiaoxiaoNeural")
    ap.add_argument("--rate", default="+6%")
    ap.add_argument("--mobile", action="store_true")
    args = ap.parse_args()
    scenes = load_scenes(args.mobile)
    print("配音音色", args.voice, "语速", args.rate, "| 场景", len(scenes))
    asyncio.run(synth_all(scenes, args.voice, args.rate, args.mobile))
    return 0


if __name__ == "__main__":
    sys.exit(main())
