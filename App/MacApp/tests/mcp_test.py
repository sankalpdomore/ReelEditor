#!/usr/bin/env python3
# Drives reel-mcp over stdio and checks every tool: results, the project file, schema rejection, undo and redo, exports
# with ffprobe, sampled frames and audio levels. The media it uses are in tests/media, only ever read.
#   swift build && python3 tests/mcp_test.py .build/debug/reel-mcp <scratch folder>
import hashlib
import json, os, re, shutil, subprocess, sys, time

BIN, SCRATCH = sys.argv[1], sys.argv[2]
HOME = os.path.join(SCRATCH, "home")
MEDIA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "media")
def doc(n):
    return json.load(open(os.path.join(HOME, n + ".reel.json")))
shutil.rmtree(HOME, ignore_errors=True)
os.makedirs(HOME)
os.makedirs(os.path.join(HOME, "_music"))
shutil.copy(os.path.join(MEDIA, "music.m4a"), os.path.join(HOME, "_music", "bed.m4a"))
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env = dict(os.environ, REEL_EDITOR_HOME=HOME, REEL_EDITOR_NO_OPEN="1",
           REEL_WHISPERX_SCRIPT=os.path.join(REPO, "Resources", "transcribe_whisperx.py"), REEL_AUDIT_SCRIPT=os.path.join(REPO, "Resources", "audit_audio.py"), REEL_VAD_SCRIPT=os.path.join(REPO, "Resources", "speech_vad.py"), REEL_NO_TRASH="1", REEL_NO_DECIPHER="1",
           REEL_FIND_ROOTS=os.path.join(SCRATCH, "find-roots"))
# Reduce echo runs DeepFilterNet's deep-filter, which npm run fetch:deep-filter puts in App/build/engine
DEEP_FILTER = os.environ.get("REEL_DEEP_FILTER") or os.path.join(os.path.dirname(REPO), "build", "engine", "deep-filter")
if os.path.exists(DEEP_FILTER): env["REEL_DEEP_FILTER"] = DEEP_FILTER
proc = subprocess.Popen([BIN], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, text=True, bufsize=1)
nid = 0
results = []
called = set()


def rpc(method, params=None):
    global nid
    nid += 1
    proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": nid, "method": method, "params": params or {}}) + "\n")
    proc.stdin.flush()
    while True:
        line = proc.stdout.readline()
        if not line:
            raise RuntimeError("server closed")
        msg = json.loads(line)
        if msg.get("id") == nid:
            return msg


def call(name, args=None):
    called.add(name)
    m = rpc("tools/call", {"name": name, "arguments": args or {}})
    r = m["result"]
    text = r["content"][0]["text"]
    if r.get("isError"):
        return False, text
    return True, r.get("structuredContent", json.loads(text))


def check(label, cond, detail=""):
    results.append((label, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "  :: " + str(detail)[:400]))


def ok(name, args=None, label=None):
    good, r = call(name, args)
    check(label or name, good, r)
    return r if good else {}


def bad(name, args, expect_code, label=None):
    good, r = call(name, args)
    check(label or f"{name} rejects {expect_code}", (not good) and str(r).startswith(expect_code), r)


def pj(n):
    return doc(n)["project"]


def past(n):
    try:
        return len(doc(n).get("history", {}).get("past", []))
    except FileNotFoundError:
        return 0


def pixel(file, t, x, y):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", file, "-frames:v", "1", "-vf", f"format=rgb24,crop=1:1:{x}:{y}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    return tuple(raw[:3]) if len(raw) >= 3 else None


def band_dark(file, t, y0, y1, w):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", file, "-frames:v", "1", "-vf", f"format=rgb24,crop={w}:{y1 - y0}:0:{y0}", "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout
    return sum(1 for b in raw if b < 30) / max(1, len(raw))


def band_yellow(file, t, y0, y1, w):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", file, "-frames:v", "1", "-vf", f"format=rgb24,crop={w}:{y1 - y0}:0:{y0}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    n = len(raw) // 3
    return sum(1 for i in range(n) if raw[3 * i] > 180 and raw[3 * i + 1] > 180 and raw[3 * i + 2] < 90) / max(1, n)


def volume(file, ss=None, t=None):
    args = ["ffmpeg", "-v", "info"] + (["-ss", str(ss)] if ss is not None else []) + ["-i", file] + (["-t", str(t)] if t else []) + ["-af", "volumedetect", "-f", "null", "-"]
    err = subprocess.run(args, capture_output=True, text=True).stderr
    mean = re.search(r"mean_volume: (-?[\d.]+|-inf) dB", err)
    mx = re.search(r"max_volume: (-?[\d.]+|-inf) dB", err)
    f = lambda m: -200.0 if not m or m.group(1) == "-inf" else float(m.group(1))
    return f(mean), f(mx)


def probe(file):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", file], capture_output=True, text=True).stdout
    return json.loads(out)


def export(n, **kw):
    r = ok("export", dict({"project": n, "wait": True}, **kw), f"export {n} {kw}")
    return r.get("result", {})


# ---------------------------------------------------------------------------------------------------------------------
init = rpc("initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "mcp-test", "version": "1"}})
check("initialize", "result" in init, init)
tools = rpc("tools/list")["result"]["tools"]
names = {t["name"] for t in tools}
web_missing = "add_comment add_face_overlay approve_cuts check_sources create_draft_reel edit_comment get_draft_reel get_timeline import_video list_comments list_reels list_video_looks open_project_folder record_generation_cost relink_source rename_reel reopen_comment resolve_comment reveal_in_finder save_video_look set_caption_position set_clip_look set_clip_placement set_clip_title set_draft_need_status set_draft_published set_draft_section_status set_face_window set_music set_reel_caption set_reel_status set_references set_title_text set_video_look set_voice_eq set_voice_gain split_overlay".split()
check("tools/list has every web tool", all(n in names for n in web_missing), [n for n in web_missing if n not in names])
check("every schema is an object with additionalProperties false", all(t["inputSchema"].get("type") == "object" and t["inputSchema"].get("additionalProperties") is False for t in tools))
check("no em dash in any description", not any("—" in t["description"] or "—" in json.dumps(t["inputSchema"]) for t in tools))
print(f"{len(tools)} tools")

# ---------------------------------------------------------------------------------------------------------------------
# A project, the old tools
r = ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": "blue", "transcribe": False})
B = "blue"
check("create_project origin recorded", pj(B)["main"].get("origin", "").endswith("blue.mp4"), pj(B)["main"])
r = ok("import_video", {"path": f"{MEDIA}/test.mp4", "name": "colour", "transcribe": False, "link": False}, "import_video (alias, copy)")
check("import_video link false copies the video", pj("colour")["main"]["file"].endswith("colour source.mp4") and os.path.exists(os.path.join(HOME, "colour source.mp4")), pj("colour")["main"])
bad("create_project", {"path": f"{MEDIA}/blue.mp4", "name": "blue", "transcribe": False}, "exists")
r = ok("list_projects")
check("list_projects lists both", {p["name"] for p in r.get("projects", [])} >= {"blue", "colour"}, r)
r = ok("list_reels")
check("list_reels has reels", len(r.get("reels", [])) >= 2, r)
r = ok("get_project", {"project": B})
check("get_project new fields", all(k in r for k in ["look", "music", "voiceGain", "captionPos", "status", "references", "pendingWords", "titleHides", "comments"]), list(r.keys()))
r = ok("get_timeline", {"reel": B, "words": False}, "get_timeline with reel")
check("reel taken as project", r.get("project") == B, r.get("project"))
words = [{"w": w, "s": i * 0.5 + 0.05, "e": i * 0.5 + 0.45} for i, w in enumerate("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen".split())]
json.dump(words, open(os.path.join(SCRATCH, "words.json"), "w"))
ok("import_transcript", {"project": B, "path": os.path.join(SCRATCH, "words.json")})
r = ok("get_project", {"project": B})
check("words imported", len(r.get("words", [])) == 15, len(r.get("words", [])))
# Reading the words a page at a time, with the pauses between them (2 Nov 2026).
r = ok("get_words", {"project": B, "limit": 5})
lines = r.get("text", "").split("\n")
check("get_words gives index start end word lines", lines[0] == "0 0.05 0.45 one" and r.get("shown") == 5 and r.get("nextStart") == 5 and r.get("totalWords") == 15, r)
r = ok("get_words", {"project": B, "start": 13}, "get_words from a word index")
check("get_words from start reads to the end without a next page", r.get("text", "").split("\n")[0].startswith("13 ") and r.get("shown") == 2 and "nextStart" not in r, r)
r = ok("get_words", {"project": B, "from": 2.0, "to": 3.0, "pause": 0.1}, "get_words between two times with pauses")
check("get_words keeps to from and to and lists pauses, the one before the page too", r.get("text", "").split("\n") == ["pause 0.10 s, 1.95 to 2.05", "4 2.05 2.45 five", "pause 0.10 s, 2.45 to 2.55", "5 2.55 2.95 six"] and "pause 0.10 s, 2.45 to 2.55" in r.get("text", "") and r.get("shown") == 2, r)
# Paragraphs and what Claude is working on, shown in the app's transcript (2 Nov 2026).
focus_file = os.path.join(HOME, "_cache", B, "focus.json")
r = ok("get_paragraphs", {"project": B})
check("get_paragraphs lists the app's paragraphs with their words and times", r.get("count") == 1 and r["paragraphs"][0]["firstWord"] == 0 and r["paragraphs"][0]["lastWord"] == 14 and r["paragraphs"][0]["start"] == 0.05 and r["paragraphs"][0]["opens"].startswith("one two"), r)
r = ok("get_words", {"project": B, "paragraph": 0}, "get_words of one paragraph")
check("get_words paragraph reads it whole and shows Claude reading it", r.get("shown") == 15 and json.load(open(focus_file))["action"] == "Reading paragraph 1 of 1", (r.get("shown"), open(focus_file).read() if os.path.exists(focus_file) else None))
bad("get_words", {"project": B, "paragraph": 5}, "not_found", "get_words of a paragraph that is not there")
r = ok("set_focus", {"project": B, "action": "Checking the joins", "from": 2, "to": 4})
f = json.load(open(focus_file))
check("set_focus shows Claude's own words over the span of those words", f["action"] == "Checking the joins" and f["start"] == 1.05 and f["end"] == 2.45 and f["by"], f)
ok("set_focus", {"project": B, "done": True}, "set_focus done")
check("set_focus done clears it", not os.path.exists(focus_file))
bad("set_focus", {"project": B, "action": "x"}, "invalid_input", "set_focus needs a span")
long_words = [{"w": f"w{i}", "s": i * 0.002, "e": i * 0.002 + 0.001} for i in range(1600)]
json.dump(long_words, open(os.path.join(SCRATCH, "long.json"), "w"))
ok("import_transcript", {"project": B, "path": os.path.join(SCRATCH, "long.json")}, "import a long transcript")
r = ok("get_project", {"project": B}, "get_project of a long transcript")
check("get_project leaves out a long transcript and points at get_words", "words" not in r and r.get("wordsOmitted") == 1600 and "get_words" in r.get("readWordsWith", ""), {k: r.get(k) for k in ["wordsOmitted", "readWordsWith"]})
r = ok("get_project", {"project": B, "words": True}, "get_project with words true")
check("words true still gives every word", len(r.get("words", [])) == 1600, len(r.get("words", [])))
r = ok("get_words", {"project": B}, "get_words first page of a long transcript")
check("get_words pages a long transcript at 1500", r.get("shown") == 1500 and r.get("nextStart") == 1500, {k: r.get(k) for k in ["shown", "nextStart"]})
ok("import_transcript", {"project": B, "path": os.path.join(SCRATCH, "words.json")}, "back to the short transcript")
bad("get_words", {"project": B, "limit": 0}, "invalid_input", "get_words rejects a limit of 0")
# The audio audit on the project's own files: runs WhisperX when it is installed, says so when it is not.
good, r = call("audit_audio", {"project": B, "to": 4})
if good:
    check("audit_audio returns findings with edit times and what was heard", isinstance(r.get("findings"), list) and r.get("found") == len(r["findings"]) and all({"start", "end", "why", "heard"} <= set(f) for f in r["findings"]), r)
    # Every finding says what kind it is; a spot where more was heard than written and no Claude was asked (REEL_NO_DECIPHER)
    # comes with the words around it to judge (4 Nov 2026).
    check("audit_audio findings each have a kind", all(f.get("kind") in ("stretched", "uncovered", "unchecked", "repeat", "restart", "missed") for f in r["findings"]), r)
    check("an unread repeat spot gives the transcript and heard words", all("heardWords" in f and "transcriptWords" in f for f in r["findings"] if f.get("kind") == "unchecked"), r)
else:
    check("audit_audio without WhisperX says so", str(r).startswith("no_transcriber"), r)

# cut_range from MCP waits for approval
h0 = past(B)
r = ok("cut_range", {"project": B, "start": 1.0, "end": 1.5})
cuts = pj(B)["edits"]["cuts"]
check("cut_range from MCP is pending", len(cuts) == 1 and cuts[0].get("pending") is True, cuts)
check("cut_range shows Claude applying trims there", json.load(open(focus_file)) | {"t": 0, "by": ""} == {"action": "Applying trims", "start": 1.0, "end": 1.5, "t": 0, "by": ""}, open(focus_file).read())
ok("cut_range", {"project": B, "start": 6.0, "end": 6.5, "approved": True}, "cut_range approved")
check("approved cut is not pending", any(c.get("pending") is None and c["start"] == 6.0 for c in pj(B)["edits"]["cuts"]), pj(B)["edits"]["cuts"])
ok("restore_range", {"project": B, "start": 6.0, "end": 6.5})
# Many cuts in one call, and an edit answers with a short summary, not the whole state (2 Nov 2026): a trim pass of 73
# cuts that got the whole state back after each one filled the chat Claude's context.
h1 = past(B)
r = ok("cut_range", {"project": B, "ranges": [{"start": 2.0, "end": 2.3}, {"start": 3.0, "end": 3.4}]}, "cut_range with ranges")
check("cut_range with ranges makes every cut in one undo step", len(r.get("cuts", [])) == 2 and r.get("ranges") == 2 and past(B) == h1 + 1 and sum(1 for c in pj(B)["edits"]["cuts"] if c["start"] in (2.0, 3.0)) == 2, r)
check("an edit answers with a short summary, not the whole state", "state" not in r and "keep" not in r and len(json.dumps(r)) < 600 and r.get("waitingCuts", 0) >= 2 and "editDuration" in r and r.get("canUndo") is True, r)
check("cut_range with ranges shows Claude applying trims over all of them", json.load(open(focus_file)) | {"t": 0, "by": ""} == {"action": "Applying trims", "start": 2.0, "end": 3.4, "t": 0, "by": ""}, open(focus_file).read())
ok("undo", {"project": B}, "undo the cuts made with ranges")
check("one undo takes back every cut of a ranges call", not any(c["start"] in (2.0, 3.0) for c in pj(B)["edits"]["cuts"]), pj(B)["edits"]["cuts"])
n0 = len(pj(B)["edits"]["cuts"])
bad("cut_range", {"project": B, "ranges": [{"start": 2.0, "end": 2.3}, {"start": 9999, "end": 10000}]}, "invalid_range", "cut_range with a range past the end")
check("a ranges call with a bad range cuts nothing", len(pj(B)["edits"]["cuts"]) == n0, pj(B)["edits"]["cuts"])
ok("delete_words", {"project": B, "indexes": [4, 5]})
check("delete_words from MCP pending", pj(B)["edits"].get("pendingWords") == [4, 5], pj(B)["edits"])
ok("delete_words", {"project": B, "indexes": [8], "approved": True}, "delete_words approved")
check("approved word not pending", 8 in pj(B)["edits"]["deleted"] and 8 not in pj(B)["edits"].get("pendingWords", []), pj(B)["edits"])
r = ok("get_project", {"project": B})
check("words carry pending", r["words"][4].get("pending") is True and r.get("waitingCuts") == 3, (r["words"][4], r.get("waitingCuts")))
h1 = past(B)
r = ok("approve_cuts", {"project": B, "words": [4]})
check("approve_cuts one word", pj(B)["edits"].get("pendingWords") == [5] and r.get("waiting") == 2, (pj(B)["edits"].get("pendingWords"), r.get("waiting")))
ok("approve_cuts", {"project": B})
check("approve_cuts all", not pj(B)["edits"].get("pendingWords") and not any(c.get("pending") for c in pj(B)["edits"]["cuts"]), pj(B)["edits"])
ok("undo", {"project": B}, "undo approve all")
check("undo brings the pending cut back", any(c.get("pending") for c in pj(B)["edits"]["cuts"]), pj(B)["edits"]["cuts"])
ok("redo", {"project": B}, "redo approve all")
check("redo approves again", not any(c.get("pending") for c in pj(B)["edits"]["cuts"]), pj(B)["edits"]["cuts"])
ok("restore_words", {"project": B, "indexes": [4, 5, 8]})
ok("correct_word", {"project": B, "index": 0, "text": "One"})
ok("split_clip", {"project": B, "at": 4.0})
r = ok("get_project", {"project": B, "words": False})
check("two clips after split", len(r["clips"]) == 2, r["clips"])
ok("trim_clip", {"project": B, "clip": "c2", "out": 7.5})
ok("rename_clip", {"project": B, "clip": "c1", "label": "Part 1, opener"})
ok("mute_clip_audio", {"project": B, "clip": "c2", "muted": True})
ok("mute_clip_audio", {"project": B, "clip": "c2", "muted": False}, "mute_clip_audio off")
r = ok("add_clip", {"project": B, "path": f"{MEDIA}/silent.mp4", "in": 0, "out": 2, "transcribe": False})
check("add_clip created c3", r.get("created") == "c3", r.get("created"))
ok("reorder_clips", {"project": B, "order": ["c1", "c3", "c2"]})
ok("reorder_clips", {"project": B, "order": ["c1", "c2", "c3"]}, "reorder_clips back")
ok("delete_clip", {"project": B, "clip": "c3"})
# The agent's tools (6 Dec 2026): clips by place or name, move_clip, add_clip after or at, trim_clip by edit time, images.
def order(n):
    return [c["id"] for c in pj(n)["edits"]["clips"]]
r = ok("add_clip", {"project": B, "path": f"{MEDIA}/silent.mp4", "in": 0, "out": 2, "transcribe": False, "label": "Silent bit", "after": "1"}, "add_clip after a clip by place")
check("Clip 2 is c2 wherever it plays", ok("move_clip", {"project": B, "clip": "Clip 2", "index": 2}, "move_clip by the name the app shows").get("clip") == "c2")
check("add_clip after put it second", order(B) == ["c1", r.get("created"), "c2"], order(B))
ok("move_clip", {"project": B, "clip": "silent bit", "after": "3"}, "move_clip by name after a place")
check("move_clip put it last", order(B) == ["c1", "c2", "c3"], order(B))
ok("move_clip", {"project": B, "clip": "last", "to": 0}, "move_clip to an edit time")
check("move_clip to 0 put it first", order(B)[0] == "c3", order(B))
ok("move_clip", {"project": B, "clip": "c3", "before": "c2"}, "move_clip before")
check("move_clip before", order(B) == ["c1", "c3", "c2"], order(B))
h = past(B)
ok("undo", {"project": B}, "undo move_clip")
check("move_clip is one undo step", past(B) == h - 1 and order(B)[0] == "c3", order(B))
bad("move_clip", {"project": B, "clip": "nope", "index": 0}, "no_such_clip", "move_clip names a clip that is not there")
bad("move_clip", {"project": B, "clip": "first"}, "invalid_input", "move_clip needs a place")
bad("trim_clip", {"project": B, "clip": "c99", "out": 1}, "no_such_clip", "trim_clip keeps its own error for a missing id")
c1 = next(c for c in pj(B)["edits"]["clips"] if c["id"] == "c1")
c1s = next(c.get("editStart", c.get("start")) for c in ok("get_project", {"project": B, "words": False})["clips"] if c["id"] == "c1")
r = ok("trim_clip", {"project": B, "clip": "Part 1, opener", "to": c1s + 3.5}, "trim_clip by name to an edit time")
c1b = next(c for c in pj(B)["edits"]["clips"] if c["id"] == "c1")
check("trim_clip to keeps 3.5 s", abs((c1b["out"] - c1b["in"]) - 3.5) < 0.01, c1b)
ok("undo", {"project": B}, "undo trim_clip by time")
bad("trim_clip", {"project": B, "clip": "c1", "from": 999}, "invalid_range", "trim_clip from outside the clip")
r = ok("add_clip", {"project": B, "path": f"{MEDIA}/silent.mp4", "in": 0, "out": 1, "transcribe": False, "at": 1.0}, "add_clip at an edit time")
check("add_clip at starts there", r.get("start") == 1.0, r)
ok("undo", {"project": B}, "undo add_clip at")
img = os.path.join(HOME, "card.png")
subprocess.run(["/opt/homebrew/bin/ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:s=640x800", "-frames:v", "1", img], check=True)
r = ok("add_image", {"project": B, "path": img, "duration": 1.5, "before": "first"}, "add_image as a clip")
cl = pj(B)["edits"]["clips"]
check("add_image put a 1.5 s clip first", cl[0]["id"] == r.get("created") and abs(cl[0]["out"] - cl[0]["in"] - 1.5) < 0.05 and os.path.exists(r.get("still", "")), cl[0])
ok("undo", {"project": B}, "undo add_image")
r = ok("add_image", {"project": B, "path": img, "as": "overlay", "start": 1, "duration": 2}, "add_image as an overlay")
ov = next((o for o in pj(B)["edits"]["audioOverlays"] if o["id"] == r.get("created")), {})
check("add_image overlay has a window and no sound", ov.get("window", {}).get("w") == 0.8 and ov.get("gain") == 0 and ov.get("start") == 1, ov)
ok("undo", {"project": B}, "undo add_image overlay")
bad("add_image", {"project": B, "path": f"{MEDIA}/silent.mp4"}, "invalid_path", "add_image refuses a video")
ok("delete_clip", {"project": B, "clip": "silent bit"}, "delete_clip by name")
check("back to two clips", order(B) == ["c1", "c2"], order(B))
ok("set_captions", {"project": B, "enabled": True})
ok("set_title", {"project": B, "enabled": True, "text": "Hiring alert!"})
ok("set_speed", {"project": B, "speed": 1})
ok("set_sections", {"project": B, "sections": [{"title": "Opening", "from": 0}, {"title": "Middle", "from": 6}]})
ok("list_animation_kinds")
r = ok("add_animation", {"project": B, "kind": "text-pop", "start": 0.5, "end": 2.0, "text": "Hi"})
aid = r.get("created")
ok("update_animation", {"project": B, "id": aid, "text": "Hello"})
ok("get_animations", {"project": B})
ok("set_animations", {"project": B, "animations": [{"kind": "counter", "start": 1, "end": 3, "from": 0, "to": 10}]})
ok("remove_animation", {"project": B, "id": "a1"})
ok("get_status", {"project": B})
ok("open_in_app", {"project": B})
ok("get_logs", {"limit": 5})
ok("create_project", {"path": f"{MEDIA}/silent.mp4", "name": "silent", "transcribe": True}, "create_project of a silent video skips transcribing")
bad("transcribe", {"project": "silent", "wait": True}, "no_audio", "transcribe a video with no sound")
bad("transcribe_source", {"project": B}, "invalid_input", "transcribe_source needs source or overlay")
bad("transcribe_source", {"project": B, "source": "s9"}, "not_found", "transcribe_source unknown source")

# ---------------------------------------------------------------------------------------------------------------------
# Overlays: voice over, face overlay, split, window, eq
r = ok("add_audio_overlay", {"project": B, "path": f"{MEDIA}/tone8k.m4a", "start": 0.5, "transcribe": False})
check("add_audio_overlay without start works", ok and r.get("created") == "o1", r.get("created"))
check("transcribe false makes it a sound effect", pj(B)["edits"]["audioOverlays"][0].get("sound") is True, pj(B)["edits"]["audioOverlays"][0])
h = past(B)
ok("update_audio_overlay", {"project": B, "id": "o1", "bass": 3, "treble": 6, "sound": False, "gain": 1.5})
o1 = pj(B)["edits"]["audioOverlays"][0]
check("update_audio_overlay eq and sound saved", o1.get("eq") == {"bass": 3, "treble": 6} and "sound" not in o1 and o1["gain"] == 1.5, o1)
check("update_audio_overlay leaves an undo step", past(B) == h + 1, (h, past(B)))
bad("update_audio_overlay", {"project": B, "id": "o1", "bass": 20}, "invalid_input", "bass 20 rejected by schema")
ok("update_audio_overlay", {"project": B, "id": "o1", "bass": 0, "treble": 0}, "eq back to 0")
check("eq 0 leaves the field out", "eq" not in pj(B)["edits"]["audioOverlays"][0], pj(B)["edits"]["audioOverlays"][0])
# A whole layer's volume at once (Sankalp, 7 Dec 2026): every piece of a voice layer split many times, in proportion
lo = pj(B)["edits"]["audioOverlays"][0]
lname, h0 = lo["label"], past(B)
sp = ok("split_overlay", {"project": B, "id": "o1", "at": round(lo["start"] + 0.4, 3)}, "layer volume: split the voice in two").get("created")
ok("update_audio_overlay", {"project": B, "id": sp, "gain": 0.75}, "layer volume: the second piece quieter")
h = past(B)
r = ok("set_layer_volume", {"project": B, "layer": lname, "gain": 3})
g = {o["id"]: o["gain"] for o in pj(B)["edits"]["audioOverlays"]}
check("set_layer_volume raises every piece and keeps their difference", g.get("o1") == 3 and g.get(sp) == 1.5 and r.get("volumeBefore") == 1.5 and r.get("volume") == 3, (g, r))
check("set_layer_volume is one undo step", past(B) == h + 1, (h, past(B)))
ok("undo", {"project": B}, "undo set_layer_volume")
g = {o["id"]: o["gain"] for o in pj(B)["edits"]["audioOverlays"]}
check("undo brings every piece's volume back at once", g.get("o1") == 1.5 and g.get(sp) == 0.75, g)
ok("update_audio_overlay", {"project": B, "id": sp, "gain": 0}, "layer volume: the second piece silenced")
ok("set_layer_volume", {"project": B, "ids": ["o1", sp], "scale": 2}, "set_layer_volume by ids and scale")
g = {o["id"]: o["gain"] for o in pj(B)["edits"]["audioOverlays"]}
check("a silenced piece stays at 0, and scale multiplies", g.get("o1") == 3 and g.get(sp) == 0, g)
ok("set_layer_volume", {"project": B, "all": True, "gain": 20 / 2}, "set_layer_volume over every voice layer")
check("all takes every voice layer, at most 10", max(o["gain"] for o in pj(B)["edits"]["audioOverlays"] if not o.get("window") and not o.get("sound")) == 10, pj(B)["edits"]["audioOverlays"])
bad("set_layer_volume", {"project": B, "layer": "Nobody"}, "not_found", "set_layer_volume of a layer that is not there")
bad("set_layer_volume", {"project": B, "layer": lname}, "invalid_input", "set_layer_volume needs gain or scale")
while past(B) > h0: ok("undo", {"project": B}, "undo the layer volume checks")
check("the layer volume checks are undone", [o["id"] for o in pj(B)["edits"]["audioOverlays"]] == ["o1"] and pj(B)["edits"]["audioOverlays"][0]["gain"] == 1.5, pj(B)["edits"]["audioOverlays"])
r = ok("add_face_overlay", {"project": B, "path": f"{MEDIA}/portrait.mp4", "start": 1.0, "out": 4, "transcribe": False, "label": "Face",
                           "window": {"x": 0.05, "y": 0.5, "w": 0.2, "radius": 30, "moves": [{"at": 1.5, "x": 0.7, "y": 0.3}]}})
fid = r.get("created")
face = next((o for o in pj(B)["edits"]["audioOverlays"] if o["id"] == fid), {})
check("face overlay saved with window", face.get("window", {}).get("w") == 0.2 and face["window"]["moves"][0]["dur"] == 0.35, face)
bad("add_face_overlay", {"project": B, "path": f"{MEDIA}/portrait.mp4", "transcribe": False}, "invalid_input", "add_face_overlay needs window")
bad("add_face_overlay", {"project": B, "path": f"{MEDIA}/portrait.mp4", "window": {"x": 0, "y": 0, "w": 3}}, "invalid_input", "window w 3 rejected")
h = past(B)
ok("set_face_window", {"project": B, "id": fid, "window": {"x": 0.6, "y": 0.4, "w": 0.25, "ratio": 1}})
face = next(o for o in pj(B)["edits"]["audioOverlays"] if o["id"] == fid)
check("set_face_window replaced the window", face["window"] == {"x": 0.6, "y": 0.4, "w": 0.25, "ratio": 1}, face["window"])
ok("undo", {"project": B}, "undo set_face_window")
face = next(o for o in pj(B)["edits"]["audioOverlays"] if o["id"] == fid)
check("undo restores the window", face["window"]["w"] == 0.2, face["window"])
ok("redo", {"project": B}, "redo set_face_window")
bad("set_face_window", {"project": B, "id": "o1", "window": {"x": 0, "y": 0, "w": 0.2}}, "not_found", "set_face_window on a voice over")
ok("set_face_window", {"project": B, "id": fid, "window": {"x": 0.05, "y": 0.5, "w": 0.2, "moves": [{"at": 1.5, "x": 0.6, "y": 0.5, "dur": 0.5}]}}, "set_face_window with moves")
r = ok("split_overlay", {"project": B, "id": fid, "at": 3.0})
second = next((o for o in pj(B)["edits"]["audioOverlays"] if o["id"] == r.get("created")), {})
check("split_overlay carries the window on", second.get("start") == 3.0 and abs(second.get("window", {}).get("x", 0) - 0.6) < 0.01 and "moves" not in second.get("window", {}), second)
ok("undo", {"project": B}, "undo split_overlay")
check("undo split leaves one face", len([o for o in pj(B)["edits"]["audioOverlays"] if o.get("window")]) == 1, pj(B)["edits"]["audioOverlays"])
bad("split_overlay", {"project": B, "id": fid, "at": 0.2}, "invalid_range", "split_overlay outside")
face = next(o for o in pj(B)["edits"]["audioOverlays"] if o["id"] == fid)
ok("trim_overlay", {"project": B, "id": fid, "from": face["start"] + 0.5, "to": face["start"] + 1.5}, "trim_overlay by edit time")
f2 = next(o for o in pj(B)["edits"]["audioOverlays"] if o["id"] == fid)
check("trim_overlay keeps what played where", abs(f2["start"] - face["start"] - 0.5) < 0.01 and abs(f2["in"] - face["in"] - 0.5) < 0.01 and abs(f2["out"] - f2["in"] - 1.0) < 0.01, f2)
ok("undo", {"project": B}, "undo trim_overlay")
bad("trim_overlay", {"project": B, "id": fid}, "invalid_input", "trim_overlay needs from or to")
bad("update_audio_overlay", {"project": B, "id": "nobody here", "gain": 1}, "no_such_overlay", "an overlay name that is not there")

# ---------------------------------------------------------------------------------------------------------------------
# Clip title, look, placement (undoable)
h = past(B)
ok("set_clip_title", {"project": B, "clip": "c2", "visible": False})
check("set_clip_title saved and undoable", pj(B)["edits"]["clips"][1].get("hideTitle") is True and past(B) == h + 1, pj(B)["edits"]["clips"][1])
r = ok("get_project", {"project": B, "words": False})
check("titleHides in state", len(r.get("titleHides", [])) == 1, r.get("titleHides"))
ok("set_clip_look", {"project": B, "clip": "c1", "values": {"saturation": -100}, "name": "Grey"})
check("set_clip_look own look", pj(B)["edits"]["clips"][0].get("look", {}).get("saturation") == -100 and pj(B)["edits"]["clips"][0]["look"].get("name") == "Grey", pj(B)["edits"]["clips"][0])
ok("set_clip_look", {"project": B, "clips": ["c1", "c2"], "off": True}, "set_clip_look off on two")
check("set_clip_look off", all(c.get("hideLook") for c in pj(B)["edits"]["clips"]), pj(B)["edits"]["clips"])
ok("set_clip_look", {"project": B, "clips": ["c1", "c2"], "reel_look": True}, "set_clip_look reel")
check("set_clip_look reel clears", not any(c.get("hideLook") or c.get("look") for c in pj(B)["edits"]["clips"]), pj(B)["edits"]["clips"])
ok("undo", {"project": B}, "undo set_clip_look")
check("undo set_clip_look brings off back", all(c.get("hideLook") for c in pj(B)["edits"]["clips"]), pj(B)["edits"]["clips"])
ok("redo", {"project": B}, "redo set_clip_look")
bad("set_clip_look", {"project": B}, "invalid_input", "set_clip_look needs a clip")
bad("set_clip_look", {"project": B, "clip": "c1", "look": "nope"}, "not_found", "set_clip_look unknown saved look")
ok("set_clip_placement", {"project": B, "clip": "c1", "zoom": 0.5})
check("set_clip_placement saved", pj(B)["edits"]["clips"][0].get("place") == {"zoom": 0.5, "x": 0, "y": 0}, pj(B)["edits"]["clips"][0])
ok("set_clip_placement", {"project": B, "clip": "c1", "x": 0.25}, "set_clip_placement keeps zoom")
check("set_clip_placement merged", pj(B)["edits"]["clips"][0].get("place") == {"zoom": 0.5, "x": 0.25, "y": 0}, pj(B)["edits"]["clips"][0])
bad("set_clip_placement", {"project": B, "clip": "c1", "zoom": 9}, "invalid_input", "zoom 9 rejected")
bad("set_clip_placement", {"project": B, "clip": "c1"}, "invalid_input", "placement needs a field")
ok("set_clip_placement", {"project": B, "clip": "c1", "reset": True}, "set_clip_placement reset")
check("reset removes place", "place" not in pj(B)["edits"]["clips"][0], pj(B)["edits"]["clips"][0])
ok("undo", {"project": B}, "undo placement reset")
check("undo brings the place back", pj(B)["edits"]["clips"][0].get("place", {}).get("x") == 0.25, pj(B)["edits"]["clips"][0])
ok("split_clip", {"project": B, "at": 1.0}, "split keeps clip fields")
cl = pj(B)["edits"]["clips"]
check("split carries place and label", cl[1].get("place") == cl[0].get("place") and cl[1].get("label") == cl[0].get("label"), cl)
ok("undo", {"project": B}, "undo split")

# ---------------------------------------------------------------------------------------------------------------------
# Settings: no undo step
h = past(B)
ok("set_video_look", {"project": B, "saturation": 40, "vignette": 30, "name": "Warm"})
check("set_video_look saved", pj(B)["edits"].get("look", {}).get("saturation") == 40 and pj(B)["edits"]["look"].get("name") == "Warm", pj(B)["edits"].get("look"))
ok("set_video_look", {"project": B, "contrast": 10}, "set_video_look merges")
check("set_video_look kept old values", pj(B)["edits"]["look"].get("saturation") == 40 and pj(B)["edits"]["look"].get("contrast") == 10, pj(B)["edits"]["look"])
bad("set_video_look", {"project": B, "saturation": 200}, "invalid_input", "saturation 200 rejected")
r = ok("save_video_look", {"name": "Screen look", "sharpness": 40, "vignette": 20, "default": True})
check("save_video_look wrote a file", os.path.exists(os.path.join(HOME, "_looks", "screen-look.json")), r)
r = ok("save_video_look", {"name": "Reel warm", "project": B}, "save_video_look from a project")
r = ok("list_video_looks", {"reel": B})
check("list_video_looks lists two with a default", len(r.get("looks", [])) == 2 and sum(1 for l in r["looks"] if l["default"]) == 1, r)
ok("set_video_look", {"project": B, "template": "Screen look"}, "set_video_look template")
check("template laid on", pj(B)["edits"]["look"].get("sharpness") == 40 and pj(B)["edits"]["look"].get("saturation", 0) == 0, pj(B)["edits"]["look"])
ok("set_clip_look", {"project": B, "clip": "c2", "look": "Screen look"}, "set_clip_look saved look")
check("clip carries saved look by name", pj(B)["edits"]["clips"][1].get("look", {}).get("name") == "Screen look", pj(B)["edits"]["clips"][1])
ok("set_video_look", {"project": B, "reset": True}, "set_video_look reset")
check("reset clears look", "look" not in pj(B)["edits"], pj(B)["edits"].get("look"))
r = ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": "default-look", "transcribe": False}, "new project after a default look")
check("new project starts with the default look", pj("default-look")["edits"].get("look", {}).get("name") == "Screen look", pj("default-look")["edits"].get("look"))
h = past(B)
ok("set_reel_caption", {"project": B, "text": "A caption for the post"})
check("caption saved", pj(B)["edits"].get("caption") == "A caption for the post")
ok("set_reel_caption", {"project": B, "text": "  "}, "set_reel_caption clear")
check("caption cleared", "caption" not in pj(B)["edits"])
ok("set_title_text", {"project": B, "text": "Big news"})
check("title text saved", pj(B)["edits"].get("titleText") == "Big news")
ok("set_title_text", {"project": B, "reset": True}, "set_title_text reset")
check("title text reset", "titleText" not in pj(B)["edits"])
ok("set_title_text", {"project": B, "text": "Hiring alert!"}, "set_title_text again")
ok("set_caption_position", {"project": B, "y": 300})
h += 1  # the caption's place is part of its style, an undo step since 2 Nov 2026
check("caption position saved in the caption style", pj(B)["edits"].get("captionStyle", {}).get("y") == 300 and pj(B)["edits"].get("captionStyle", {}).get("x") == 0 and "captionPos" not in pj(B)["edits"], pj(B)["edits"].get("captionStyle"))
bad("set_caption_position", {"project": B, "y": -5}, "invalid_input", "caption y -5 rejected")
ok("set_voice_gain", {"project": B, "gain": 2.5})
check("voice gain saved", pj(B)["edits"].get("voiceGain") == 2.5)
bad("set_voice_gain", {"project": B, "gain": 11}, "invalid_input", "voice gain 11 rejected")
ok("set_voice_eq", {"project": B, "bass": 4})
ok("set_voice_eq", {"project": B, "treble": -3}, "set_voice_eq keeps bass")
check("voice eq merged", pj(B)["edits"].get("voiceEq") == {"bass": 4, "treble": -3}, pj(B)["edits"].get("voiceEq"))
ok("set_voice_eq", {"project": B, "bass": 0, "treble": 0}, "set_voice_eq off")
check("voice eq off removed", "voiceEq" not in pj(B)["edits"])
ok("set_voice_gain", {"project": B, "gain": 1}, "set_voice_gain back to 1")
check("voice gain 1 removed", "voiceGain" not in pj(B)["edits"])
ok("set_references", {"project": B, "references": [{"kind": "format", "title": "Format", "path": "projects/x/format"}, {"kind": "json", "title": "Manifest", "path": "tools/x.json"}]})
check("references saved", len(pj(B)["edits"].get("references", [])) == 2)
bad("set_references", {"project": B, "references": [{"kind": "pdf", "title": "x", "path": "y"}]}, "invalid_input", "reference kind pdf rejected")
ok("set_reel_status", {"project": B, "status": "live"})
check("status live", pj(B)["edits"].get("status") == "live")
bad("set_reel_status", {"project": B, "status": "gone"}, "invalid_input", "status gone rejected")
ok("set_reel_status", {"project": B, "status": "draft"}, "set_reel_status draft")
ok("set_reel_status", {"project": B, "status": "published"}, "set_reel_status published")
check("published is saved as live", pj(B)["edits"].get("status") == "live")
ok("set_reel_status", {"project": B, "status": "draft"}, "set_reel_status back to draft")
r = ok("add_post_link", {"project": B, "url": "https://www.linkedin.com/posts/sankalp-123", "postedAt": "2026-11-05"})
check("add_post_link reads LinkedIn from the link and sets live", r.get("platform") == "LinkedIn" and r.get("added") is True and pj(B)["edits"].get("status") == "live", r)
r = ok("add_post_link", {"project": B, "url": "https://x.com/sankalp/status/1", "platform": "twitter", "note": "thread"}, "add_post_link x")
check("twitter is named X", r.get("platform") == "X", r)
r = ok("add_post_link", {"project": B, "url": "https://x.com/sankalp/status/1", "note": "thread, pinned"}, "add_post_link same link again")
posts = pj(B)["edits"].get("posts", [])
check("the same link is updated, not added twice", r.get("added") is False and len(posts) == 2 and posts[1]["note"] == "thread, pinned" and posts[1]["platform"] == "X", posts)
check("get_project lists posts", len(ok("get_project", {"project": B}, "get_project posts").get("posts", [])) == 2)
bad("add_post_link", {"project": B, "url": "linkedin post"}, "invalid_url", "add_post_link rejects a non link")
ok("remove_post_link", {"project": B, "url": "https://x.com/sankalp/status/1"})
check("post removed, status kept", [x["platform"] for x in pj(B)["edits"].get("posts", [])] == ["LinkedIn"] and pj(B)["edits"].get("status") == "live")
bad("remove_post_link", {"project": B, "url": "https://x.com/none"}, "not_found", "remove_post_link unknown link")
ok("remove_post_link", {"project": B, "url": "https://www.linkedin.com/posts/sankalp-123"}, "remove_post_link last")
check("no posts left", "posts" not in pj(B)["edits"] or not pj(B)["edits"]["posts"])
ok("set_reel_status", {"project": B, "status": "draft"}, "set_reel_status draft again")
ok("record_generation_cost", {"project": B, "items": [{"kind": "argon-video", "part": "opener"}, {"kind": "heygen-voice", "part": "part2", "seconds": 30}, {"kind": "argon-video", "part": "part3", "failed": True}]})
cost = pj(B)["edits"].get("cost", {})
check("cost lines and totals", len(cost.get("items", [])) == 3 and cost["total"]["byCurrency"].get("INR") == 16.25 and cost["total"]["generations"] == 2 and cost["total"]["failed"] == 1 and abs(cost["total"]["inr"] - (16.25 + 0.5 * 0.049 * 96.3)) < 0.02, cost)
ok("record_generation_cost", {"project": B, "remove": ["g3"]}, "record_generation_cost remove")
check("cost line removed", [x["id"] for x in pj(B)["edits"]["cost"]["items"]] == ["g1", "g2"], pj(B)["edits"]["cost"]["items"])
ok("record_generation_cost", {"project": B, "items": [{"kind": "argon-video", "part": "part4", "cost": 0, "currency": "INR", "account": "work"}]}, "record_generation_cost add")
check("new line gets g3", pj(B)["edits"]["cost"]["items"][-1]["id"] == "g3", pj(B)["edits"]["cost"]["items"])
r = ok("set_music", {"project": B, "track": "bed", "gain": 0.4, "fadeIn": 0.5})
check("music saved", pj(B)["edits"].get("music", {}).get("track") == "bed" and pj(B)["edits"]["music"]["gain"] == 0.4, pj(B)["edits"].get("music"))
r = ok("get_project", {"project": B, "words": False})
check("musicFile resolved", str(r.get("musicFile", "")).endswith("_music/bed.m4a"), r.get("musicFile"))
bad("set_music", {"project": B, "track": "/no/such.m4a"}, "not_found", "set_music missing track")
ok("set_music", {"project": B, "none": True}, "set_music none")
check("none removes the track", pj(B)["edits"]["music"].get("none") is True and "track" not in pj(B)["edits"]["music"], pj(B)["edits"]["music"])
ok("set_music", {"project": B, "track": "bed"}, "set_music track brings it back")
check("track brings music back", "none" not in pj(B)["edits"]["music"], pj(B)["edits"]["music"])
check("settings left no undo step", past(B) == h, (h, past(B)))

# ---------------------------------------------------------------------------------------------------------------------
# Comments
r = ok("add_comment", {"project": B, "from": 2, "to": 3, "comment": "Tighten this"})
cid = r.get("comment", {}).get("id")
check("word comment", r.get("comment", {}).get("words") == "three four" and r["comment"]["start"] == 1.05, r)
r = ok("add_comment", {"project": B, "start": 2.0, "end": 3.5, "comment": "Range note"}, "add_comment on a range")
check("range comment", r.get("comment", {}).get("range") is True and r["comment"]["from"] == -1, r)
bad("add_comment", {"project": B, "from": 3, "to": 99, "comment": "x"}, "invalid_input", "add_comment outside the words")
bad("add_comment", {"project": B, "comment": "x"}, "invalid_input", "add_comment with nothing to point at")
ok("edit_comment", {"project": B, "id": cid, "comment": "Tighten this part"})
r = ok("list_comments", {"project": B})
check("two unresolved", r.get("unresolved") == 2 and len(r.get("comments", [])) == 2, r)
ok("resolve_comment", {"project": B, "id": cid, "note": "Cut two words"})
r = ok("list_comments", {"project": B, "status": "resolved"}, "list_comments resolved")
check("resolved with note", len(r.get("comments", [])) == 1 and r["comments"][0].get("resolution") == "Cut two words" and r["comments"][0]["comment"] == "Tighten this part", r)
ok("reopen_comment", {"project": B, "id": cid})
r = ok("list_comments", {"project": B, "status": "all"}, "list_comments all")
check("reopened", all(c["status"] == "unresolved" for c in r.get("comments", [])) and "resolution" not in r["comments"][0], r)
bad("resolve_comment", {"project": B, "id": "nope"}, "not_found", "resolve unknown comment")

# ---------------------------------------------------------------------------------------------------------------------
# Drafts
D = "2026-10-31-test-draft-v1"
ok("create_draft_reel", {"project": D, "title": "Test draft", "summary": "Two parts", "references": [{"kind": "format", "title": "F", "path": "a/b"}],
                         "sections": [{"part": "Part 1", "title": "Opener", "script": "Hello", "needs": [{"kind": "talking-head", "label": "Generate the opener", "required": True}, {"kind": "voice", "label": "Make the voice", "required": False}]},
                                      {"part": "Part 2", "title": "Close", "script": "Bye", "logo": "whatfix"}]})
bad("create_draft_reel", {"project": D, "title": "x", "sections": [{"part": "1", "title": "t", "script": "s"}]}, "exists", "create_draft_reel twice")
bad("create_draft_reel", {"project": B, "title": "x", "sections": [{"part": "1", "title": "t", "script": "s"}]}, "exists", "create_draft_reel on a project")
bad("create_draft_reel", {"project": "x-draft", "title": "x", "sections": []}, "invalid_input", "create_draft_reel with no sections")
r = ok("get_draft_reel", {"project": D})
check("draft read back", r.get("draft", {}).get("sections", [{}])[0].get("needs", [{}])[0].get("status") == "todo", r)
r = ok("list_projects", {}, "list_projects with a draft")
check("draft listed", any(p["name"] == D and p["draft"] for p in r.get("projects", [])), r)
r = ok("set_draft_need_status", {"project": D, "section": "d1", "step": "voice", "status": "running"})
d = doc(D)["draft"]
check("need running marks part running", d["sections"][0]["needs"][1]["status"] == "running" and d["sections"][0]["status"] == "running", d["sections"][0])
ok("set_draft_need_status", {"project": D, "section": "d1", "step": 1, "status": "done"}, "set_draft_need_status by index")
d = doc(D)["draft"]
check("part back to pending when no step runs", d["sections"][0]["status"] == "pending", d["sections"][0])
bad("set_draft_need_status", {"project": D, "section": "d1", "step": True, "status": "done"}, "invalid_input", "step true rejected")
bad("set_draft_need_status", {"project": D, "section": "d1", "step": 7, "status": "done"}, "not_found", "step 7 not found")
r = ok("set_draft_section_status", {"project": D, "section": "d1", "status": "done", "needsDone": True})
check("section done", r.get("done") == 1 and r.get("pending") == 1, r)
bad("set_draft_section_status", {"project": D, "section": "d9", "status": "done"}, "not_found", "unknown section")
r = ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": D, "transcribe": False}, "create_project into the draft folder")
r = ok("set_draft_published", {"project": D, "post": "test-post", "section": "d2", "script": "Went live", "blocks": [{"label": "Caption", "text": "The caption"}], "links": [{"label": "Reel", "url": "https://example.com"}]})
d = doc(D)["draft"]
check("published recorded", d.get("post") == "test-post" and d["sections"][1]["blocks"][0]["text"] == "The caption" and r.get("pending") == 0, (d, r))
check("published sets live", pj(D)["edits"].get("status") == "live", pj(D)["edits"])

# ---------------------------------------------------------------------------------------------------------------------
# Sources, Finder, rename
moved = os.path.join(SCRATCH, "moved")
os.makedirs(moved, exist_ok=True)
shutil.copy(f"{MEDIA}/tone8k.m4a", os.path.join(moved, "tone8k-copy.m4a"))
r = ok("check_sources", {"project": B})
check("check_sources all found", r.get("missing") == 0 and len(r.get("sources", [])) >= 3, r)
r = ok("relink_source", {"project": B, "source": "o1", "path": os.path.join(moved, "tone8k-copy.m4a")})
o1 = pj(B)["edits"]["audioOverlays"][0]
check("relink_source pointed the overlay at the file", o1["file"].endswith("moved/tone8k-copy.m4a") and o1.get("origin", "").endswith("tone8k-copy.m4a"), o1)
hist = doc(B)["history"]
check("relink patched the history", not any(o.get("file", "").endswith("media/tone8k.m4a") for s in hist["past"] + hist["future"] for o in (s["snap"].get("audioOverlays") or [])), "old path left in history")
bad("relink_source", {"project": B, "source": "main", "path": f"{MEDIA}/silent.mp4"}, "duration_mismatch", "relink wrong length")
ok("relink_source", {"project": B, "source": "main", "path": f"{MEDIA}/blue.mp4"}, "relink main same file")
bad("relink_source", {"project": B, "source": "s7", "path": f"{MEDIA}/blue.mp4"}, "not_found", "relink unknown source")
bad("relink_source", {"project": B, "source": "main"}, "invalid_input", "relink with no path")

# find_source: a missing video looked for on this Mac, only with leave from App settings (searchMac in settings.json),
# and in folders named in the chat without it. REEL_FIND_ROOTS stands in for the home folders; Spotlight is off here.
SETTINGS = os.path.join(HOME, "settings.json")
def search_mac(on):
    s = json.load(open(SETTINGS)) if os.path.exists(SETTINGS) else {}
    s["searchMac"] = on
    json.dump(s, open(SETTINGS, "w"))
roots = os.path.join(SCRATCH, "find-roots")
shutil.rmtree(roots, ignore_errors=True)
shutil.rmtree(os.path.join(SCRATCH, "find-src"), ignore_errors=True)
shutil.rmtree(os.path.join(SCRATCH, "find-named"), ignore_errors=True)
os.makedirs(os.path.join(roots, "Downloads", "audit", "day 2"))
os.makedirs(os.path.join(SCRATCH, "find-src"))
F = "find-test"
first = os.path.join(SCRATCH, "find-src", "IMG_9001.mp4")
shutil.copy(f"{MEDIA}/blue.mp4", first)
ok("create_project", {"path": first, "name": F, "transcribe": False}, "create find project")
os.remove(first)
bad("find_source", {"project": F}, "not_allowed", "find_source needs leave from App settings")
r = ok("check_sources", {"project": F})
check("the moved video is missing", r.get("missing") == 1, r)
moved_to = os.path.join(roots, "Downloads", "audit", "day 2", "img_9001.MP4")
shutil.copy(f"{MEDIA}/blue.mp4", moved_to)
shutil.copy(f"{MEDIA}/silent.mp4", os.path.join(roots, "Downloads", "IMG_9001.mp4"))  # same name, another length
search_mac(True)
r = ok("find_source", {"project": F}, "find_source lists candidates")
src = (r.get("sources") or [{}])[0]
c = src.get("candidates") or []
check("found by name in any case, length matching, best first", c and c[0]["path"] == moved_to and c[0]["nameMatches"] and c[0]["lengthMatches"], c)
check("the same name of another length listed after it", len(c) == 2 and c[1]["nameMatches"] and not c[1]["lengthMatches"], c)
check("listing links nothing", os.path.realpath(pj(F)["main"]["file"]) == os.path.realpath(first) and r.get("relinked") == 0 and r.get("missing") == 1, r)
r = ok("find_source", {"project": F, "relink": True}, "find_source relinks a sure match")
check("relinked to the match", r.get("relinked") == 1 and r["sources"][0].get("relinked") == moved_to and pj(F)["main"]["file"] == moved_to and r.get("missing") == 0, r)
r = ok("find_source", {"project": F}, "find_source with nothing missing")
check("nothing missing, nothing searched for", r.get("sources") == [] and r.get("missing") == 0, r)
# Copies of one file: the newest is linked. A renamed copy in a folder named in the chat, found by its length alone, waits.
os.remove(moved_to)
older = os.path.join(roots, "Desktop", "IMG_9001.mp4")
os.makedirs(os.path.dirname(older))
shutil.copy(f"{MEDIA}/blue.mp4", older)
os.utime(older, (time.time() - 3600, time.time() - 3600))
newer = os.path.join(roots, "Downloads", "audit", "IMG_9001.mp4")
shutil.copy(f"{MEDIA}/blue.mp4", newer)
r = ok("find_source", {"project": F, "source": "main", "relink": True}, "find_source with two copies")
check("the newest copy linked", r["sources"][0].get("relinked") == newer and len(r["sources"][0]["candidates"]) == 3, r)
search_mac(False)
named = os.path.join(SCRATCH, "find-named")
os.makedirs(named)
os.remove(newer)
shutil.copy(f"{MEDIA}/blue.mp4", os.path.join(named, "renamed take.mp4"))
r = ok("find_source", {"project": F, "folders": [named], "relink": True}, "find_source in a named folder without leave")
s0 = (r.get("sources") or [{}])[0]
check("a named folder alone is searched", [os.path.realpath(x) for x in r.get("searched", [])] == [os.path.realpath(named)], r)
check("a renamed copy is found by its length and left for Sankalp", s0.get("candidates") and s0["candidates"][0]["lengthMatches"] and not s0["candidates"][0]["nameMatches"] and "relinked" not in s0 and "No sure match" in s0.get("note", ""), s0)
check("the Desktop copy outside the named folder is not listed", not any(x["path"] == older for x in s0.get("candidates", [])), s0)
ok("relink_source", {"project": F, "source": "main", "path": os.path.join(named, "renamed take.mp4")}, "relink the pick")
bad("find_source", {"project": F, "folders": [os.path.join(SCRATCH, "no-such-folder")]}, "not_found", "find_source in a missing folder")
bad("find_source", {"project": F, "source": "s9", "folders": [named]}, "not_found", "find_source of an unknown source")
ok("open_project_folder", {"project": B})
bad("reveal_in_finder", {"project": B, "file": "/etc/hosts"}, "invalid_path", "reveal outside the project")

# ---------------------------------------------------------------------------------------------------------------------
# Exports: picture and sound
base = f"{SCRATCH}/out"
os.makedirs(base, exist_ok=True)
# A clean project for render checks.
R = "render"
ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": R, "transcribe": False}, "create render project")
ok("set_video_look", {"project": R, "reset": True}, "render: no default look")
res = export(R, path=f"{base}/plain.mp4")
p = probe(f"{base}/plain.mp4")
check("plain export is an mp4 of 8 s", abs(float(p["format"]["duration"]) - 8) < 0.2 and any(s["codec_type"] == "video" and s["width"] == 1280 for s in p["streams"]), p)
px = pixel(f"{base}/plain.mp4", 2, 640, 360)
check("plain export is blue", px and px[2] > 150 and px[0] < 90, px)
mean0, max0 = volume(f"{base}/plain.mp4")

ok("set_video_look", {"project": R, "saturation": -100}, "render: grey look")
res = export(R, path=f"{base}/grey.mp4")
check("export reports the compositor", res.get("compositor") is True, res)
px = pixel(f"{base}/grey.mp4", 2, 640, 360)
check("look renders: saturation -100 is grey", px and max(px) - min(px) < 12 and 40 < max(px) < 200, px)
ok("set_video_look", {"project": R, "reset": True}, "render: look off")
ok("split_clip", {"project": R, "at": 4.0}, "render: split")
ok("set_clip_look", {"project": R, "clip": "c2", "values": {"temperature": 100}}, "render: warm clip 2")
ok("set_clip_placement", {"project": R, "clip": "c1", "zoom": 0.5}, "render: clip 1 half size")
res = export(R, path=f"{base}/placed.mp4")
corner, centre = pixel(f"{base}/placed.mp4", 1, 20, 20), pixel(f"{base}/placed.mp4", 1, 640, 360)
check("placement renders: corner black, centre blue", corner and max(corner) < 20 and centre and centre[2] > 150 and centre[0] < 90, (corner, centre))
warm = pixel(f"{base}/placed.mp4", 6, 640, 360)
blue = pixel(f"{base}/plain.mp4", 6, 640, 360)
check("clip look renders: temperature +100 is warmer", warm and blue and (warm[0] - warm[2]) > (blue[0] - blue[2]) + 20 and min(warm) < 200, (warm, blue))
c2px = pixel(f"{base}/placed.mp4", 6, 20, 20)
check("clip 2 is not placed", c2px and c2px[2] > 100 and c2px[1] < 160, c2px)

# Filters over the whole reel (Sankalp, 24 Nov 2026)
fl = ok("list_video_filters", {"project": R})
check("there are 20 filters, none on", len(fl.get("filters", [])) == 20 and fl.get("current") is None, fl)
ok("set_video_filter", {"project": R, "filter": "Noir"}, "filter by name")
check("filter saved by id at full strength", pj(R)["edits"].get("filter") == {"id": "noir", "strength": 100}, pj(R)["edits"].get("filter"))
res = export(R, path=f"{base}/noir.mp4")
nx = pixel(f"{base}/noir.mp4", 2, 640, 360)
check("noir renders black and white", nx and max(nx) - min(nx) < 16, nx)
ok("set_video_filter", {"project": R, "strength": 40}, "filter strength only")
check("filter kept, strength 40", pj(R)["edits"].get("filter") == {"id": "noir", "strength": 40}, pj(R)["edits"].get("filter"))
res = export(R, path=f"{base}/noir40.mp4")
nx40 = pixel(f"{base}/noir40.mp4", 2, 640, 360)
check("at 40% the colour comes back in part", nx40 and nx and (nx40[2] - nx40[0]) > (nx[2] - nx[0]) + 20 and nx40[2] > nx40[0], (nx40, nx))
ok("set_video_filter", {"project": R, "filter": "cinematic", "strength": 100}, "filter cinematic")
res = export(R, path=f"{base}/film.mp4")
check("a filter export uses the compositor", res.get("compositor") is True, res)
bad("set_video_filter", {"project": R, "filter": "clarendon"}, "not_found", "an unknown filter refused")
bad("set_video_filter", {"project": R, "strength": 120}, "invalid_input", "strength 120 rejected")
ok("set_video_filter", {"project": R, "filter": "none"}, "filter none")
check("filter none takes it off", "filter" not in pj(R)["edits"] or pj(R)["edits"]["filter"] is None, pj(R)["edits"].get("filter"))
gp = ok("get_project", {"project": R})
check("get_project lists the filter", '"filter"' in json.dumps(gp), "")

# Caption styles from Subtle (Sankalp, 2 Dec 2026): presets, highlights, numbers as figures, the giant word behind
cp = ok("list_caption_presets")
check("25 caption styles, 4 of them behind you", len(cp.get("presets", [])) == 25 and sum(1 for p in cp["presets"] if p["kind"] == "behind") == 4, cp)
pk = next((p for p in cp["presets"] if p["id"] == "punch"), {})
check("each caption style carries its whole look, for the app's previews", all(isinstance(p.get("style"), dict) and p["style"].get("font") for p in cp["presets"]) and pk.get("style", {}).get("highlight") == "#c8ff2e" and pk["style"].get("animation") == "pop", pk)
ok("set_caption_style", {"project": R, "preset": "Punch"}, "caption preset by name")
st = ok("get_caption_style", {"project": R})["style"]
check("punch: Montserrat Black capitals, hidden upcoming words, lime spoken word", st.get("font") == "Montserrat Black" and st.get("uppercase") is True and st.get("upcomingOpacity") == 0 and st.get("highlight") == "#c8ff2e", st)
ok("set_caption_style", {"project": R, "preset": "glide", "color": "#ff0000"}, "preset with a field on top")
st = ok("get_caption_style", {"project": R})["style"]
check("glide with red text, the script highlight kept", st.get("color") == "#ff0000" and st.get("emphasisFont") == "Pinyon Script", st)
bad("set_caption_style", {"project": R, "preset": "nope"}, "not_found", "an unknown caption style refused")
bad("set_caption_style", {"project": R, "emphasis": "loud"}, "invalid_input", "emphasis loud rejected")
ok("highlight_caption_words", {"project": R, "start": 1, "end": 2, "reason": "the price"}, "highlight a stretch")
hl = ok("get_caption_style", {"project": R}).get("highlights", [])
check("the highlight is kept with its reason", len(hl) == 1 and hl[0]["on"] is True and hl[0]["reason"] == "the price", hl)
ok("highlight_caption_words", {"project": R, "start": 3, "end": 4, "on": False}, "keep a stretch from the highlight")
check("two picks now", len(ok("get_caption_style", {"project": R}).get("highlights", [])) == 2)
ok("undo", {"project": R}, "undo the second pick")
check("undo takes the pick back", len(ok("get_caption_style", {"project": R}).get("highlights", [])) == 1)
ok("highlight_caption_words", {"project": R, "clear": True}, "clear the highlights")
check("no picks left", ok("get_caption_style", {"project": R}).get("highlights") == [])
ok("set_caption_style", {"project": R, "preset": "classic"}, "back to the classic captions")

# Spoken numbers, auto highlights and the giant word behind, on a project of its own with words that say a price
G = "gold"
ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": G, "transcribe": False}, "create gold project")
ok("set_video_look", {"project": G, "reset": True}, "gold: no look")
gw = [{"w": w, "s": 0.3 + i * 0.4, "e": 0.3 + i * 0.4 + 0.35} for i, w in enumerate("the gold price is five thousand dollars".split())]
json.dump(gw, open(os.path.join(SCRATCH, "gold.json"), "w"))
ok("import_transcript", {"project": G, "path": os.path.join(SCRATCH, "gold.json")}, "gold: words")
ok("set_captions", {"project": G, "enabled": True}, "gold: captions on")
ok("set_caption_style", {"project": G, "preset": "cover"}, "gold: cover style")
gl = ok("get_caption_style", {"project": G, "lines": True}).get("lines", [])
texts = " ".join(l["text"] for l in gl)
check("five thousand dollars is written $5,000", "$5,000" in texts and "thousand" not in texts.lower(), texts)
check("$5,000 gets the highlight", any("$5,000" in l.get("highlighted", []) for l in gl), gl)
check("caption lines carry their words with when each is spoken, inside the line", bool(gl) and all(l.get("words") and " ".join(w["w"] for w in l["words"]) == l["text"] and l["start"] - 0.01 <= l["words"][0]["s"] <= l["words"][-1]["e"] <= l["end"] + 0.6 for l in gl), gl[:2])
check("the highlighted word is marked em among the line's words", any(w.get("em") and w["w"] == "$5,000" for l in gl for w in l.get("words", [])), gl)
res = export(G, path=f"{base}/gold-cover.mp4")
check("a behind you export uses the compositor", res.get("compositor") is True, res)
# The giant $5,000 sits in the upper part of a blue frame with no one in it: the band there is no longer plain blue.
def band_white(file, t, y0, y1, w):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", file, "-frames:v", "1", "-vf", f"format=rgb24,crop={w}:{y1 - y0}:0:{y0}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    n = len(raw) // 3
    return sum(1 for i in range(n) if min(raw[3 * i], raw[3 * i + 1], raw[3 * i + 2]) > 200) / max(1, n)
big = band_white(f"{base}/gold-cover.mp4", 2.6, 80, 280, 1280)
plain_band = band_white(f"{base}/plain.mp4", 2.6, 80, 280, 1280)
check("the giant $5,000 is drawn in the upper band", big > 0.02 and plain_band < 0.005, (big, plain_band))

# The captions fitted to the footage and letters that move (Subtle, Sankalp, 2 Dec 2026)
bad("set_caption_style", {"project": G, "letters": "wobble"}, "invalid_input", "letters wobble rejected")
bad("set_caption_style", {"project": G, "legibility": "glow"}, "invalid_input", "legibility glow rejected")
bad("set_caption_style", {"project": G, "color": "auto"}, "invalid_input", "the text colour cannot be auto")
ok("set_caption_style", {"project": G, "preset": "flip"}, "gold: flip style")
st = ok("get_caption_style", {"project": G})["style"]
check("flip: letters flip, accent from the footage, off faces", st.get("letters") == "flip" and st.get("emphasisColor") == "auto" and st.get("avoidFace") is True, st)
gc = ok("get_caption_style", {"project": G, "lines": True})
pal = gc.get("fit", {}).get("palette") or {}
check("an accent is picked from the footage", re.match(r"^#[0-9a-f]{6}$", pal.get("accent", "")) is not None, gc.get("fit"))
check("a plain blue frame has no faces: no line moves", all("y" not in l for l in gc.get("lines", [])), gc.get("lines"))
res = export(G, path=f"{base}/gold-flip.mp4")
check("letters that flip are drawn by the compositor", res.get("compositor") is True, res)
# The line sits 68% down the 720 high frame: nothing there before its first word, the words there once spoken.
early = band_white(f"{base}/gold-flip.mp4", 0.2, 440, 540, 1280)
later = band_white(f"{base}/gold-flip.mp4", 1.75, 440, 540, 1280)
check("flipped letters appear as their words are spoken", early < 0.002 and later > 0.01, (early, later))
ok("set_caption_style", {"project": G, "letters": "type"}, "gold: typed letters")
res = export(G, path=f"{base}/gold-type.mp4")
a, b = band_white(f"{base}/gold-type.mp4", 0.45, 440, 540, 1280), band_white(f"{base}/gold-type.mp4", 1.75, 440, 540, 1280)
check("typed letters grow as they are spoken", 0 < a < b, (a, b))
# Legibility: white on the calm blue reads, so no help; a dark blue text on it does not, so it gets help, and none with off.
ok("set_caption_style", {"project": G, "letters": "none", "emphasisColor": "#ffffff", "color": "#ffffff", "legibility": "auto"}, "gold: white text")
lines = ok("get_caption_style", {"project": G, "lines": True}).get("lines", [])
check("white on calm blue gets no help", all("help" not in l for l in lines), lines)
ok("set_caption_style", {"project": G, "color": "#1a1a90", "emphasisColor": "#1a1a90"}, "gold: dark blue text")
gc = ok("get_caption_style", {"project": G, "lines": True})
check("dark blue on blue gets a soft shadow", gc["fit"].get("help") == "halo" and all(l.get("help", 0) > 0.5 for l in gc["lines"]), gc)
res = export(G, path=f"{base}/gold-halo.mp4")
ok("set_caption_style", {"project": G, "legibility": "off"}, "gold: legibility off")
check("legibility off gives no help", all("help" not in l for l in ok("get_caption_style", {"project": G, "lines": True}).get("lines", [])))
res = export(G, path=f"{base}/gold-nohalo.mp4")
halo_dark, plain_dark = band_dark(f"{base}/gold-halo.mp4", 1.75, 440, 540, 1280), band_dark(f"{base}/gold-nohalo.mp4", 1.75, 440, 540, 1280)
check("the shadow darkens the frame round the letters", halo_dark > plain_dark + 0.003, (halo_dark, plain_dark))
ok("set_caption_style", {"project": G, "legibility": "scrim", "color": "#1a1a90"}, "gold: a band")
check("a band is reported", ok("get_caption_style", {"project": G, "lines": True})["fit"].get("help") == "scrim")
# Cuts: a line never runs across a join to another video, and a join that jumps in test.mp4 is looked at.
C = "cuts"
ok("create_project", {"path": f"{MEDIA}/test.mp4", "name": C, "transcribe": False}, "create cuts project")
cw = [{"w": f"w{i}", "s": 0.1 + i * 0.3, "e": 0.1 + i * 0.3 + 0.25} for i in range(26)]
json.dump(cw, open(os.path.join(SCRATCH, "cuts.json"), "w"))
ok("import_transcript", {"project": C, "path": os.path.join(SCRATCH, "cuts.json")}, "cuts: words")
ok("set_captions", {"project": C, "enabled": True}, "cuts: captions on")
ok("set_caption_style", {"project": C, "maxWords": 6, "maxWidth": 1900, "size": 40}, "cuts: long lines")
ok("cut_range", {"project": C, "start": 1.1, "end": 5.0, "approved": True}, "cuts: a jump of four seconds")
gc = ok("get_caption_style", {"project": C, "lines": True})
cuts = gc.get("fit", {}).get("cuts", [])
# Edit time puts the join at 1.1, the end of what is kept before the jump.
check("the jump is found as a cut", any(abs(c - 1.1) < 0.05 for c in cuts), gc.get("fit"))
check("no line runs across it", not any("w2" in l["text"].split() and "w16" in l["text"].split() for l in gc["lines"]) and any(l["text"].startswith("w16") for l in gc["lines"]), gc["lines"])
ok("set_caption_style", {"project": C, "splitAtCuts": False}, "cuts: off")
gc = ok("get_caption_style", {"project": C, "lines": True})
check("with splitAtCuts off a line runs across the jump", gc["fit"].get("cuts") == [] and any("w2" in l["text"].split() and "w16" in l["text"].split() for l in gc["lines"]), gc)

# Music from a link: refused before anything is downloaded
bad("add_music_from_link", {"project": R, "url": "not a link"}, "invalid_url", "music link: not a link")
bad("add_music_from_link", {"project": "nope", "url": "https://www.youtube.com/watch?v=x"}, "not_found", "music link: no such project")

# Face window
F = "face"
ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": F, "transcribe": False}, "create face project")
ok("set_video_look", {"project": F, "reset": True}, "face: no look")
ok("add_face_overlay", {"project": F, "path": f"{MEDIA}/portrait.mp4", "start": 1, "transcribe": False, "window": {"x": 0.05, "y": 0.5, "w": 0.2, "moves": [{"at": 3, "x": 0.6, "y": 0.5, "dur": 0}]}}, "face: add")
res = export(F, path=f"{base}/face.mp4")
check("export reports one face", res.get("faces") == 1, res)
# window: left 64 px, 256 wide, 455 tall centred at y 360. At t 2 (local 1) it is at the left.
inside, outside, before = pixel(f"{base}/face.mp4", 2, 64 + 128, 360), pixel(f"{base}/face.mp4", 2, 900, 360), pixel(f"{base}/face.mp4", 0.5, 64 + 128, 360)
check("face window renders green over blue", inside and inside[1] > 150 and inside[2] < 80, inside)
check("outside the window stays blue", outside and outside[2] > 150 and outside[0] < 90, outside)
check("no window before its start", before and before[2] > 150 and before[0] < 90, before)
border = pixel(f"{base}/face.mp4", 2, 64 + 128, 360 - 227 + 1)
check("window has the dark #333 border", border and max(border) < 100 and max(border) - min(border) < 20, border)
moved_px = pixel(f"{base}/face.mp4", 5, int(0.6 * 1280) + 128, 360)
check("window moved at 3 s into the overlay", moved_px and moved_px[1] > 150 and moved_px[2] < 100, moved_px)
ok("set_face_window", {"project": F, "id": "o1", "window": {"x": 0.5, "y": 0.5, "w": 0.3, "ratio": 1, "radius": 0}}, "face: square window")
res = export(F, path=f"{base}/face2.mp4")
sq = pixel(f"{base}/face2.mp4", 2, 640 + 192, 360 + 160)
check("square window renders", sq and sq[1] > 150 and sq[2] < 100, sq)

# Split screen, picture in picture and floating windows (Sankalp, 7 Dec 2026): blue.mp4 is 1280x720 blue, portrait.mp4
# 720x1280 green, both with a tone.
S = "split"
ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": S, "transcribe": False}, "create split project")
ok("set_video_look", {"project": S, "reset": True}, "split: no look")
check("the split tools are listed", {"set_split_screen", "update_split_screen", "remove_split_screen", "add_floating_window", "update_floating_window", "remove_floating_window", "convert_window_layout", "list_windows"} <= names, sorted(n for n in names if "split" in n or "window" in n))
bad("set_split_screen", {"project": S, "start": 1, "end": 4}, "invalid_input", "split: needs a clip or a path")
h0 = past(S)
r = ok("set_split_screen", {"project": S, "path": f"{MEDIA}/portrait.mp4", "start": 1, "end": 4, "layout": "side", "at": "right"}, "split: side by side, the video on the right")
sid = r.get("created")
ov = (pj(S).get("edits", {}).get("audioOverlays") or [{}])[0]
check("split: one undo step, an overlay with a split window", past(S) == h0 + 1 and ov.get("window", {}).get("mode") == "split" and ov["window"]["split"]["at"] == "right" and ov["window"]["sound"] == "reel", ov)
gp = ok("get_project", {"project": S, "words": False})
check("get_project names it a split", [o.get("kind") for o in gp.get("audioOverlays", [])] == ["split"], gp.get("audioOverlays"))
res = export(S, path=f"{base}/split.mp4")
left, right, before = pixel(f"{base}/split.mp4", 2, 320, 360), pixel(f"{base}/split.mp4", 2, 960, 360), pixel(f"{base}/split.mp4", 0.5, 960, 360)
check("split: the video fills the right half", right and right[1] > 150 and right[2] < 100, right)
check("split: the reel's own picture fills the left half", left and left[2] > 150 and left[2] > left[1] + 60, left)
check("split: nothing before its start", before and before[2] > 150 and before[2] > before[1] + 60, before)
check("split: the sound is the reel's, one tone not two", -30 < volume(f"{base}/split.mp4", 1.5, 2)[0] < -15, volume(f"{base}/split.mp4", 1.5, 2))
ok("update_split_screen", {"project": S, "id": sid, "layout": "stack", "at": "bottom", "ratio": 0.5, "gap": 54, "line": "#ff0000", "sound": "voice", "captions": "seam"}, "split: top and bottom with a red line, voice only")
w = pj(S)["edits"]["audioOverlays"][0]["window"]
check("split: update keeps one overlay and sets the layout", w["split"] == {"layout": "stack", "ratio": 0.5, "at": "bottom", "gap": 54, "line": "#ff0000", "captions": "seam"} and w["sound"] == "voice", w)
res = export(S, path=f"{base}/split2.mp4")
top, line, bottom = pixel(f"{base}/split2.mp4", 2, 640, 150), pixel(f"{base}/split2.mp4", 2, 640, 360), pixel(f"{base}/split2.mp4", 2, 640, 600)
check("split: the reel on top, the video below", top and top[2] > 150 and top[2] > top[1] + 60 and bottom and bottom[1] > 150 and bottom[2] < 100, (top, bottom))
check("split: the line between them in its colour", line and line[0] > 180 and line[1] < 80 and line[2] < 80, line)
check("split: sound voice silences both videos under it", volume(f"{base}/split2.mp4", 1.5, 2)[0] < -60 and volume(f"{base}/split2.mp4", 5, 2)[0] > -30, (volume(f"{base}/split2.mp4", 1.5, 2), volume(f"{base}/split2.mp4", 5, 2)))
ok("import_transcript", {"project": S, "path": os.path.join(SCRATCH, "words.json")}, "split: words")
ok("set_captions", {"project": S, "enabled": True}, "split: captions on")
cl = ok("get_caption_style", {"project": S, "lines": True}).get("lines", [])
mid = [l for l in cl if 1.2 < (l["start"] + l["end"]) / 2 < 3.8]
check("split: captions seam puts the lines under it on the line between the halves", mid and all(l.get("y") == 540 for l in mid) and all(l.get("y") != 540 for l in cl if (l["start"] + l["end"]) / 2 > 4.2), cl)
ok("set_captions", {"project": S, "enabled": False}, "split: captions off")
bad("update_floating_window", {"project": S, "id": sid, "size": 0.3}, "not_floating", "split: a split is not changed as a floating window")
ok("update_split_screen", {"project": S, "id": sid, "sound": "video", "focus": {"x": 0.5, "y": 0.2, "zoom": 1.5}, "main_focus": {"x": 0.3, "y": 0.5, "zoom": 1}}, "split: its own sound, focus and zoom")
res = export(S, path=f"{base}/split3.mp4")
check("split: sound video plays the video's tone in place of the clips'", -30 < volume(f"{base}/split3.mp4", 1.5, 2)[0] < -15, volume(f"{base}/split3.mp4", 1.5, 2))
r = ok("convert_window_layout", {"project": S, "id": sid, "to": "pip", "corner": "tl", "size": 0.25}, "split: to picture in picture")
w = pj(S)["edits"]["audioOverlays"][0]["window"]
check("pip: a corner window keeping the focus and sound", w.get("mode") == "pip" and w.get("corner") == "tl" and w.get("sound") == "video" and w.get("focus", {}).get("zoom") == 1.5 and abs(w["x"] - 0.04) < 0.001, w)
res = export(S, path=f"{base}/pip.mp4")
inpip, outpip = pixel(f"{base}/pip.mp4", 2, 60 + 160, 40 + 200), pixel(f"{base}/pip.mp4", 2, 900, 500)
check("pip: the video in the top left corner, the reel around it", inpip and inpip[1] > 150 and inpip[2] < 100 and outpip and outpip[2] > 150, (inpip, outpip))
ok("convert_window_layout", {"project": S, "id": sid, "to": "float"}, "pip: to a floating window")
ok("update_floating_window", {"project": S, "id": sid, "shape": "1:1", "size": 0.2, "end": 5, "keyframes": [{"x": 0.2, "y": 0.5}, {"x": 0.8, "y": 0.5}], "ease": "linear", "border": False, "shadow": False}, "float: keyframes left to right")
w = pj(S)["edits"]["audioOverlays"][0]["window"]
check("float: keyframes become one linear move over its length", w.get("mode") == "float" and w.get("motion") == "path" and len(w.get("moves", [])) == 1 and w["moves"][0]["dur"] == 4 and w["moves"][0].get("ease") == "linear" and w.get("border") is False and abs(w["x"] - 0.1) < 0.001, w)
res = export(S, path=f"{base}/float.mp4")
a, b = pixel(f"{base}/float.mp4", 1.1, 256, 360), pixel(f"{base}/float.mp4", 4.9, 1024, 360)
check("float: the window starts left and ends right", a and a[1] > 150 and a[2] < 100 and b and b[1] > 150 and b[2] < 100, (a, b))
ok("update_floating_window", {"project": S, "id": sid, "motion": "corners"}, "float: hop between corners")
w = pj(S)["edits"]["audioOverlays"][0]["window"]
check("float: corners makes moves that hop", w.get("motion") == "corners" and len(w.get("moves", [])) >= 1, w)
r = ok("add_floating_window", {"project": S, "clip": "c1", "start": 5, "end": 7, "shape": "9:16", "corner": "br", "size": 0.2, "motion": "slide_in_out", "sound": "none"}, "float: a clip of the reel sliding in and out")
fid = r.get("created")
o2 = [o for o in pj(S)["edits"]["audioOverlays"] if o["id"] == fid][0]
check("float: from a clip, its file and shape", o2["file"].endswith("blue.mp4") and abs(o2["window"]["ratio"] - 1.778) < 0.001 and o2["window"]["motion"] == "slide_in_out" and o2["window"]["x"] < 0, o2)
check("list_windows lists both", [x["kind"] for x in ok("list_windows", {"project": S}).get("windows", [])] == ["float", "float"], ok("list_windows", {"project": S}))
res = export(S, path=f"{base}/float2.mp4")
check("float: sound none silences everything while it shows", volume(f"{base}/float2.mp4", 5.8, 0.4)[0] < -60, volume(f"{base}/float2.mp4", 5.8, 0.4))
h1 = past(S)
ok("remove_floating_window", {"project": S, "id": fid}, "float: remove")
ok("remove_split_screen", {"project": S, "id": sid}, "split: remove")
check("split: both off, one step each", not pj(S)["edits"].get("audioOverlays") and past(S) == h1 + 2, pj(S)["edits"].get("audioOverlays"))
ok("undo", {"project": S}, "split: undo the remove")
check("split: undo brings it back", [o["id"] for o in pj(S)["edits"].get("audioOverlays") or []] == [sid], pj(S)["edits"].get("audioOverlays"))
ok("split_overlay", {"project": S, "id": sid, "at": 3}, "split: a floating window split in two")
ws = [o["window"] for o in pj(S)["edits"]["audioOverlays"]]
check("split_overlay keeps the window's mode and motion on both halves", len(ws) == 2 and all(x.get("mode") == "float" and x.get("motion") == "corners" for x in ws), ws)
r = ok("set_split_screen", {"project": S, "clip": "c1", "start": 0, "end": 30, "at": "top", "ratio": 0.6}, "split: a clip of the reel, end past the reel's end")
check("split: an end past the video is brought in and said", "note" in r and [o for o in pj(S)["edits"]["audioOverlays"] if o["id"] == r.get("created")][0]["out"] == 8, r)

# Title hidden over a clip, caption position
T = "title"
ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": T, "transcribe": False}, "create title project")
ok("set_video_look", {"project": T, "reset": True}, "title: no look")
ok("import_transcript", {"project": T, "path": os.path.join(SCRATCH, "words.json")}, "title: words")
ok("set_title", {"project": T, "enabled": True, "text": "HIRING"}, "title: on")
ok("split_clip", {"project": T, "at": 4.0}, "title: split")
ok("set_clip_title", {"project": T, "clip": "c2", "visible": False}, "title: hide over c2")
res = export(T, path=f"{base}/title.mp4", captions=False)
y1, y2 = band_yellow(f"{base}/title.mp4", 2, 20, 140, 1280), band_yellow(f"{base}/title.mp4", 6, 20, 140, 1280)
check("title shows over c1 and is hidden over c2", y1 > 0.005 and y2 < 0.0005, (y1, y2))
ok("set_caption_position", {"project": T, "y": 200}, "title: captions near the top")
res = export(T, path=f"{base}/caps.mp4", title=False)
top, low = band_dark(f"{base}/caps.mp4", 1.1, 100, 170, 1280), band_dark(f"{base}/caps.mp4", 1.1, 560, 640, 1280)
check("captions drawn at the set position", top > 0.05 and low < 0.01, (top, low))
# Captions and text layers (2 Nov 2026): a caption style of every font property, hidden stretches, text layers.
r = ok("get_caption_style", {"project": T}, "get_caption_style")
st = r.get("style", {})
check("the built in caption look is the web editor's, Advercase in a word box", st.get("font") == "Advercase" and st.get("weight") == 700 and st.get("box") == "word" and st.get("maxWords") == 3 and r.get("landscape") is True and st.get("size") == 72, r)
check("the caption position set before styles is the project's own place", st.get("y") == 200 and r.get("own", {}).get("y") == 200, r.get("own"))
r = ok("set_caption_style", {"project": T, "font": "Inter", "weight": 900, "size": 110, "color": "#ff0", "strokeWidth": 0, "box": "line", "boxColor": "#112233", "boxOpacity": 0.5, "uppercase": True, "letterSpacing": 4, "highlight": "#00ff00", "animation": "pop", "maxWords": 2}, "set_caption_style")
st = r.get("style", {})
check("set_caption_style sets every field it is given, colours made #rrggbb", st.get("font") == "Inter" and st.get("weight") == 900 and st.get("size") == 110 and st.get("color") == "#ffff00" and st.get("box") == "line" and st.get("boxColor") == "#112233" and st.get("uppercase") is True and st.get("highlight") == "#00ff00" and st.get("animation") == "pop" and st.get("maxWords") == 2 and st.get("y") == 200, st)
check("the project keeps only the fields it sets", pj(T)["edits"]["captionStyle"].get("size") == 110 and "strokeColor" not in pj(T)["edits"]["captionStyle"], pj(T)["edits"]["captionStyle"])
ok("undo", {"project": T}, "undo set_caption_style")
check("undo takes the caption style back", pj(T)["edits"].get("captionStyle", {}).get("size") is None and pj(T)["edits"].get("captionStyle", {}).get("y") == 200, pj(T)["edits"].get("captionStyle"))
ok("redo", {"project": T}, "redo set_caption_style")
check("redo puts it back", pj(T)["edits"]["captionStyle"].get("size") == 110, pj(T)["edits"].get("captionStyle"))
r = ok("set_caption_style", {"project": T, "clear": ["size", "highlight"]}, "set_caption_style clear")
check("clear puts fields back to the default", r["style"].get("size") == 72 and r["style"].get("highlight") == "none" and r["style"].get("font") == "Inter", r["style"])
bad("set_caption_style", {"project": T, "color": "red"}, "invalid_input", "a caption colour that is not a colour")
bad("set_caption_style", {"project": T, "box": "circle"}, "invalid_input", "a box kind that does not exist")
r = ok("list_fonts", {}, "list_fonts")
check("list_fonts lists the bundled Advercase and Inter first, then the Mac's", r.get("families", [])[:2] == ["Advercase", "Inter"] and r.get("count", 0) > 10, r.get("families", [])[:5])
r = ok("set_caption_style", {"project": T, "size": 64, "saveAsDefault": True}, "set_caption_style saveAsDefault")
sett = json.load(open(os.path.join(HOME, "settings.json")))
check("saveAsDefault saves the look for new landscape projects", sett.get("captionStyleLandscape", {}).get("size") == 64 and sett.get("captionStyleLandscape", {}).get("font") == "Inter", sett.get("captionStyleLandscape"))
ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": "caps-default", "transcribe": False}, "a new project after a saved caption look")
check("a new project's captions start from the saved look", ok("get_caption_style", {"project": "caps-default"})["style"].get("size") == 64, None)
ok("set_caption_style", {"project": T, "resetDefault": True}, "set_caption_style resetDefault")
check("resetDefault clears the saved look", "captionStyleLandscape" not in json.load(open(os.path.join(HOME, "settings.json"))), None)
check("a project without its own look is back to the built in one", ok("get_caption_style", {"project": "caps-default"})["style"].get("size") == 72, None)
r = ok("set_caption_style", {"project": T, "reset": True, "burnIn": False}, "set_caption_style reset and burn in off")
check("reset clears the project's own look and burnIn turns the captions off", "captionStyle" not in pj(T)["edits"] and r["style"].get("font") == "Advercase" and pj(T)["edits"]["export"].get("captions") is False, pj(T)["edits"])
ok("set_caption_style", {"project": T, "burnIn": True, "y": 200}, "captions back on near the top")
r = ok("hide_captions", {"project": T, "start": 1, "end": 2}, "hide_captions by time")
check("hide_captions keeps a hidden stretch with an id", r.get("hidden") == "h1" and r.get("hides") == [{"id": "h1", "start": 1, "end": 2}], r)
r = ok("hide_captions", {"project": T, "start": 1.5, "end": 3}, "hide_captions overlapping")
check("an overlapping stretch joins the one it meets", r.get("hides") == [{"id": "h1", "start": 1, "end": 3}], r)
r = ok("hide_captions", {"project": T, "from": 9, "to": 10}, "hide_captions by words")
check("hide_captions by word indexes hides those words' times", len(r.get("hides", [])) == 2 and r["hides"][1]["id"] == "h2", r)
r = ok("show_captions", {"project": T, "start": 1.5, "end": 2}, "show_captions in the middle of a stretch")
check("show_captions over part of a stretch splits it", [(h["start"], h["end"]) for h in r.get("hides", [])][:2] == [(1, 1.5), (2, 3)], r)
r = ok("hide_captions", {"project": T, "clip": "c2"}, "hide_captions over a clip")
check("hide_captions over a whole clip", any(abs(h["start"] - 4) < 0.01 for h in r.get("hides", [])), r)
ok("undo", {"project": T}, "undo hide_captions")
check("undo takes a hidden stretch back", not any(abs(h["start"] - 4) < 0.01 for h in pj(T)["edits"].get("captionHides", [])), pj(T)["edits"].get("captionHides"))
r = ok("show_captions", {"project": T, "all": True}, "show_captions all")
check("show_captions all shows them everywhere", "captionHides" not in pj(T)["edits"] and r.get("hides") == [], r)
bad("show_captions", {"project": T, "id": "h9"}, "not_found", "show_captions of a stretch that is not there")
# Caption rewrites (15 Nov 2026): the captions say other words over a stretch, the sound untouched.
r = ok("edit_caption", {"project": T, "from": 2, "to": 3, "text": "Vegetation."}, "edit_caption merges two words into one")
check("edit_caption keeps a rewrite with the words heard and shows the new word over both words' time", r.get("rewrite") == "r1" and r.get("heard") == "three four" and r.get("captionWords") == [{"w": "Vegetation.", "start": 1.05, "end": 1.95}], r)
r = ok("edit_caption", {"project": T, "start": 2, "end": 3, "text": "FIVE  6"}, "edit_caption with the same number of words")
check("the same number of words keep the spoken times", r.get("captionWords") == [{"w": "FIVE", "start": 2.05, "end": 2.45}, {"w": "6", "start": 2.55, "end": 2.95}] and r.get("text") == "FIVE 6", r)
r = ok("edit_caption", {"project": T, "from": 7, "to": 7, "text": "eight and a half"}, "edit_caption with more words")
cw = r.get("captionWords", [])
check("more words share the stretch of the word heard, in order", [w["w"] for w in cw] == ["eight", "and", "a", "half"] and cw[0]["start"] == 3.55 and cw[-1]["end"] == 3.95 and all(cw[k]["end"] <= cw[k + 1]["start"] + 0.001 for k in range(3)), cw)
check("get_project lists the rewrites", [x["id"] for x in ok("get_project", {"project": T, "words": False}).get("captionRewrites", [])] == ["r1", "r2", "r3"], None)
r = ok("get_caption_style", {"project": T}, "get_caption_style with rewrites")
check("get_caption_style lists each rewrite with the words heard", [(x["text"], x["heard"]) for x in r.get("rewrites", [])] == [("Vegetation.", "three four"), ("FIVE 6", "five six"), ("eight and a half", "eight")], r.get("rewrites"))
tw = ok("get_words", {"project": T, "start": 2, "limit": 2}).get("text", "")
check("the transcript keeps the spoken words", [l.split(" ")[-1] for l in tw.split("\n")] == ["three", "four"], tw)
r = ok("edit_caption", {"project": T, "from": 2, "to": 2, "text": "Trees"}, "edit_caption over a rewrite")
check("a rewrite the stretch overlaps is replaced", r.get("replaced") == ["r1"] and len(r.get("rewrites", [])) == 3 and r.get("heard") == "three", r)
ok("undo", {"project": T}, "undo edit_caption")
check("undo puts the earlier rewrite back", next((x["text"] for x in pj(T)["edits"].get("captionRewrites", []) if x["id"] == "r1"), None) == "Vegetation.", pj(T)["edits"].get("captionRewrites"))
r = ok("edit_caption", {"project": T, "id": "r2", "text": "five, six"}, "edit_caption by id")
check("edit_caption by id changes its text", next((x["text"] for x in r.get("rewrites", []) if x["id"] == "r2"), None) == "five, six", r)
r = ok("edit_caption", {"project": T, "id": "r3"}, "edit_caption id alone")
check("edit_caption by id with no text takes it away", [x["id"] for x in r.get("rewrites", [])] == ["r1", "r2"], r)
bad("edit_caption", {"project": T, "id": "r9", "text": "x"}, "not_found", "edit_caption of a rewrite that is not there")
ok("cut_range", {"project": T, "start": 5, "end": 5.5, "approved": True}, "cut a word to rewrite")
bad("edit_caption", {"project": T, "from": 10, "to": 10, "text": "x"}, "invalid_input", "edit_caption over words that are cut")
ok("undo", {"project": T}, "undo the cut")
r = ok("edit_caption", {"project": T, "start": 0, "end": 7.5, "text": None}, "edit_caption text null over the reel")
check("text null takes every rewrite the stretch overlaps away", sorted(r.get("removed", [])) == ["r1", "r2"] and "captionRewrites" not in pj(T)["edits"], r)
bad("edit_caption", {"project": T, "start": 0, "end": 1, "text": ""}, "not_found", "edit_caption taking away where there is no rewrite")
# Captions only while the voice is heard (15 Nov 2026): a word the transcriber stretched over silence is fitted to the
# speech the Silero detector finds (19 Nov 2026), or to the loudness when the WhisperX Python is not on this Mac.
VAD = os.path.exists(os.path.expanduser("~/Coding projects/WhisperX/venv/bin/python"))
said = os.path.join(SCRATCH, "said.aiff")
subprocess.run(["say", "-o", said, "hello there"], check=True)
said_len = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", said], capture_output=True, text=True).stdout)
vfile = os.path.join(SCRATCH, "voice.mp4")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:d=7:r=30", "-f", "lavfi", "-i", "anoisesrc=a=0.002:d=7:r=16000",
                "-i", said, "-filter_complex", "[2]adelay=3000|3000,apad[v];[1][v]amix=inputs=2:duration=first:normalize=0[a]", "-map", "0:v", "-map", "[a]",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", "7", vfile], check=True)
json.dump([{"w": "hello", "s": 0.5, "e": 3.45}, {"w": "there.", "s": 3.5, "e": 6.9}], open(os.path.join(SCRATCH, "voice-words.json"), "w"))
V = "voice-fit"
ok("create_project", {"path": vfile, "name": V, "transcribe": False}, "create a project with silence round the speech")
ok("import_transcript", {"project": V, "path": os.path.join(SCRATCH, "voice-words.json")}, "voice: words stretched over the silence")
r = ok("get_caption_style", {"project": V, "lines": True}, "get_caption_style with lines")
ln = r.get("lines", [])
check("a caption comes on with the speech, not at the stretched start of its first word", len(ln) == 1 and 2.7 < ln[0]["start"] < 3.2, ln)
check("and goes off with the speech, not at the stretched end of its last word", len(ln) == 1 and ln[0]["end"] < 3 + said_len + 0.4, (ln, said_len))
w = [l.split(" ") for l in ok("get_words", {"project": V}).get("text", "").split("\n")]
check("the transcript keeps the transcriber's times", w[0][1:3] == ["0.50", "3.45"], w)
tfile = os.path.join(SCRATCH, "tone.mp4")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:d=6:r=30", "-f", "lavfi", "-i",
                "aevalsrc=0.003*(random(0)-0.5)+(between(t\\,3\\,3.6)+between(t\\,4\\,4.5))*0.8*(random(0)-0.5):s=16000:d=6",
                "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", tfile], check=True)
json.dump([{"w": "hello", "s": 0.5, "e": 3.6}, {"w": "there.", "s": 4.0, "e": 5.9}], open(os.path.join(SCRATCH, "tone-words.json"), "w"))
ok("create_project", {"path": tfile, "name": "tone-fit", "transcribe": False}, "create a project of loud noise, no speech")
ok("import_transcript", {"project": "tone-fit", "path": os.path.join(SCRATCH, "tone-words.json")}, "noise: words over it")
ln = ok("get_caption_style", {"project": "tone-fit", "lines": True}).get("lines", [])
if VAD:
    check("with the speech detector loud noise is not taken for speech, the words keep their times", len(ln) == 1 and ln[0]["start"] == 0.5 and ln[0]["end"] == 5.9, ln)
else:
    check("without the speech detector the loudness places the words", len(ln) == 1 and 2.8 < ln[0]["start"] < 3.05 and 4.4 < ln[0]["end"] < 4.7, ln)
# Caption timing for the developer only (19 Nov 2026): read only with developer true in settings.json.
def set_settings(**kw):
    p = os.path.join(HOME, "settings.json")
    st = json.load(open(p)) if os.path.exists(p) else {}
    for k, v in kw.items():
        if v is None: st.pop(k, None)
        else: st[k] = v
    json.dump(st, open(p, "w"))
def first_line(): return (ok("get_caption_style", {"project": V, "lines": True}).get("lines") or [{}])[0]
set_settings(captionTiming="transcribed")
check("a caption timing without developer true is ignored, speech is used", 2.7 < first_line().get("start", 0) < 3.2, first_line())
set_settings(developer=True)
check("as transcribed puts the captions on the transcriber's times", first_line().get("start") == 0.5 and first_line().get("end") == 6.9, first_line())
set_settings(captionTiming="loudness")
check("loudness fits them by the loudness", 2.7 < first_line().get("start", 0) < 3.2, first_line())
set_settings(captionTiming="speech")
check("speech fits them by the detector", 2.7 < first_line().get("start", 0) < 3.2, first_line())
set_settings(developer=None, captionTiming=None)
# Record new audio (21 Nov 2026): a take laid over words whose sound is bad, matched to the voice round them. The video
# says one two three, then four five six under a loud 3 kHz whine, then seven eight, over a room hiss. The take says
# four five six again, quietly, thin and with no room at all, after half a second of silence.
def say(text, out):
    subprocess.run(["say", "-o", out, text], check=True)
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], capture_output=True, text=True).stdout)
parts = [("one two three", 0.5), ("four five six", 3.0), ("seven eight", 6.0)]
lens = [say(t, os.path.join(SCRATCH, f"part{k}.aiff")) for k, (t, _) in enumerate(parts)]
rfile = os.path.join(SCRATCH, "retake.mp4")
mix = "".join(f"[{k + 2}]adelay={int(at * 1000)}|{int(at * 1000)},apad[p{k}];" for k, (_, at) in enumerate(parts))
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:d=9:r=30", "-f", "lavfi", "-i", "anoisesrc=a=0.004:d=9:r=48000"]
               + sum([["-i", os.path.join(SCRATCH, f"part{k}.aiff")] for k in range(3)], [])
               + ["-f", "lavfi", "-i", "sine=f=3000:r=48000:d=9", "-filter_complex",
                  mix + f"[5]volume='0.3*between(t,3,{3 + lens[1]:.2f})':eval=frame[w];[1][p0][p1][p2][w]amix=inputs=5:duration=first:normalize=0[a]",
                  "-map", "0:v", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-t", "9", rfile], check=True)
def spread(text, at, length):
    ws = text.split(" "); d = length / len(ws)
    return [{"w": w, "s": round(at + i * d, 2), "e": round(at + (i + 1) * d - 0.05, 2)} for i, w in enumerate(ws)]
json.dump(sum([spread(t, at, lens[k]) for k, (t, at) in enumerate(parts)], []), open(os.path.join(SCRATCH, "retake-words.json"), "w"))
R = "retake"
ok("create_project", {"path": rfile, "name": R, "transcribe": False}, "create a project whose middle words have bad sound")
ok("import_transcript", {"project": R, "path": os.path.join(SCRATCH, "retake-words.json")}, "retake: its words")
take = os.path.join(SCRATCH, "take.wav")
say("four five six", os.path.join(SCRATCH, "take-raw.aiff"))
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(SCRATCH, "take-raw.aiff"), "-af", "highpass=f=500,volume=0.15,adelay=500,apad=pad_dur=0.8", "-ar", "48000", "-ac", "1", take], check=True)
silent = os.path.join(SCRATCH, "take-silent.wav")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "2", silent], check=True)
w4, w6 = 3.0, round(3.0 + lens[1], 2)
bad("replace_audio", {"project": R, "path": silent, "start": w4, "end": w6}, "no_speech", "replace_audio with a recording of silence")
bad("replace_audio", {"project": R, "path": take, "start": 4, "end": 3}, "invalid_range", "replace_audio with end before start")
r = ok("replace_audio", {"project": R, "path": take, "start": w4, "end": w6, "script": "four, five and six", "wait": True}, "replace_audio over the words with bad sound")
tk = r.get("created")
ov = next((o for o in pj(R)["edits"].get("audioOverlays", []) if o["id"] == tk), {})
check("replace_audio lays a new take that silences the clips' sound under it", ov.get("replaces") is True and os.path.realpath(ov.get("take", "")) == os.path.realpath(take) and ov.get("label") == "New audio override" and "/_takes/retake/" in ov.get("file", ""), ov)
check("the take starts a little before the first word it replaces", 2.75 < ov.get("start", 0) <= 3.0, ov)
check("a quiet take is made louder and the room is laid under it", r.get("gainDb", 0) > 6 and r.get("roomTone") is True, r)
check("a thin take gets its low end back", any(b["hz"] < 400 and b["db"] > 2 for b in r.get("toneDb", [])), r.get("toneDb"))
check("the take is trimmed to its speech and fits before the next word", r.get("rate") == 1 and "overrun" not in r and r.get("speech", 9) < lens[1] + 0.4, r)
ln = " ".join(l["text"] for l in ok("get_caption_style", {"project": R, "lines": True}).get("lines", []))
check("the captions say the take's words in place of the words it replaces", "and six" in ln.replace(",", "") and ln.lower().count("four") == 1 and "one" in ln and "eight" in ln, ln)
res = export(R, path=f"{base}/retake.mp4", captions=False, title=False)
whine = lambda f, ss, t: volume_band(f, ss, t, 3000)
def volume_band(f, ss, t, hz):
    err = subprocess.run(["ffmpeg", "-v", "info", "-ss", str(ss), "-i", f, "-t", str(t), "-af", f"bandpass=f={hz}:w=60,volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    m = re.search(r"mean_volume: (-?[\d.]+|-inf) dB", err)
    return -200.0 if not m or m.group(1) == "-inf" else float(m.group(1))
src_w, out_w = whine(rfile, 3.3, 0.8), whine(f"{base}/retake.mp4", 3.3, 0.8)
check("the export plays the take, not the clip's sound under it", src_w - out_w > 20, (src_w, out_w))
before, during = volume(f"{base}/retake.mp4", 0.5, lens[0])[0], volume(f"{base}/retake.mp4", 3.05, lens[1] - 0.1)[0]
check("the take is about as loud as the voice before it", abs(before - during) < 5, (before, during))
after = whine(f"{base}/retake.mp4", 6.2, 0.5)
check("the clip's sound comes back after the take", volume(f"{base}/retake.mp4", 6.0, lens[2])[0] > -40 and after < -40, (after,))
bad("replace_audio", {"project": R, "path": take, "start": w4 + 0.2, "end": w6}, "take_there", "a take over a take is refused")
check("the refused take changes nothing", [o["id"] for o in pj(R)["edits"]["audioOverlays"]] == [tk], pj(R)["edits"]["audioOverlays"])
ok("update_audio_overlay", {"project": R, "id": tk, "gain": 0.3}, "turn the take down")
m = ok("match_overlay_volume", {"project": R, "id": tk}, "match_overlay_volume on a take turned down")
gm = next((o["gain"] for o in pj(R)["edits"]["audioOverlays"] if o["id"] == tk), 0)
check("match_overlay_volume measures the take quieter than the voice around it", m.get("gainBefore") == 0.3 and m.get("videoLevelDb", 0) - m.get("overlayLevelDb", 0) > 6, m)
check("match_overlay_volume brings it back up to the voice around it", 0.7 < gm < 1.5 and gm == m.get("gain") and abs(m.get("overlayLevelAfterDb", 0) - m.get("videoLevelDb", 99)) < 1.5 and "short" not in m, (gm, m))
ok("undo", {"project": R}, "undo match_overlay_volume")
check("undo puts the gain back", next((o["gain"] for o in pj(R)["edits"]["audioOverlays"] if o["id"] == tk), 0) == 0.3, pj(R)["edits"]["audioOverlays"])
ok("update_audio_overlay", {"project": R, "id": tk, "gain": 4}, "a take's volume at 400 percent, above the old 200")
check("an overlay's gain is saved up to 10", next((o["gain"] for o in pj(R)["edits"]["audioOverlays"] if o["id"] == tk), 0) == 4, pj(R)["edits"]["audioOverlays"])
bad("update_audio_overlay", {"project": R, "id": tk, "gain": 11}, "invalid_input", "an overlay's gain above 1000 percent is refused")
export(R, path=f"{base}/retake-loud.mp4", captions=False, title=False)
loud = volume(f"{base}/retake-loud.mp4", 3.05, lens[1] - 0.1)[0]
check("the export plays a take at 400 percent louder than at 100, its peaks limited", loud - during > 3, (during, loud))
ok("update_audio_overlay", {"project": R, "id": tk, "gain": 1}, "the take back at full gain")
bad("match_overlay_volume", {"project": R, "id": "o99"}, "not_found", "match_overlay_volume on no overlay")
ok("delete_audio_overlay", {"project": R, "id": tk}, "take the take off to record again")
ln = " ".join(l["text"] for l in ok("get_caption_style", {"project": R, "lines": True}).get("lines", []))
check("with the take off the video's own words are captioned again", "four five six" in ln.lower().replace(",", "").replace(".", "") and "and six" not in ln, ln)
ok("undo", {"project": R}, "undo taking the take off")
check("undo brings the take back", [o["id"] for o in pj(R)["edits"]["audioOverlays"]] == [tk], pj(R)["edits"]["audioOverlays"])
ok("cut_range", {"project": R, "start": 1.6, "end": 2.9, "approved": True}, "cut the pause before the take")
ok("delete_audio_overlay", {"project": R, "id": tk}, "take the take off before a longer one")
r3 = ok("replace_audio", {"project": R, "path": take, "start": 1.0, "end": w6, "script": "two four five six", "wait": True}, "a take over words with a cut inside")
ov3 = next((o for o in pj(R)["edits"]["audioOverlays"] if o["id"] == r3.get("created")), {})
check("a take over a cut is laid out in edit time, silence where the cut is", ov3.get("duration", 0) > (w6 - 1.0) - 0.1, (ov3, r3))
ok("edit_caption", {"project": R, "start": w4, "end": w6, "text": "Four, five, six."}, "a caption rewrite over the take's words")
ln = " ".join(l["text"] for l in ok("get_caption_style", {"project": R, "lines": True}).get("lines", []))
check("edit_caption over a take's words changes the take's captions", "Four, five, six." in ln and "and six" not in ln, ln)
# Reduce echo (7 Dec 2026): a voice over recorded in a hall. Two words a second apart, with a long echo after each; the
# cleaned copy goes beside the recording, the layer plays it louder by what the cleaning took off, and off puts it back.
if os.path.exists(DEEP_FILTER):
    l1 = say("Hello", os.path.join(SCRATCH, "hall-1.aiff")); say("there", os.path.join(SCRATCH, "hall-2.aiff"))
    hall = os.path.join(SCRATCH, "hall voice.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(SCRATCH, "hall-1.aiff"), "-i", os.path.join(SCRATCH, "hall-2.aiff"), "-filter_complex",
                    "[0]apad=pad_dur=1.2[a];[a][1]concat=n=2:v=0:a=1,aresample=48000,aecho=0.8:0.9:40|90|170|260|380:0.6|0.5|0.4|0.3|0.2,apad=pad_dur=1", "-ac", "1", hall], check=True)
    before_hash = hashlib.sha256(open(hall, "rb").read()).hexdigest()
    ho = ok("add_audio_overlay", {"project": R, "path": hall, "start": 0, "transcribe": False, "sound": False, "label": "Hall voice"}, "a voice over recorded in a hall").get("created")
    g0 = next(o["gain"] for o in pj(R)["edits"]["audioOverlays"] if o["id"] == ho)
    hw = ok("transcribe_source", {"project": R, "overlay": ho, "script": "Hello there", "wait": True}, "the hall voice's words").get("words", 0)
    layer_words = lambda: next((o.get("words", 0) for o in ok("get_project", {"project": R}).get("audioOverlays", []) if o["id"] == ho), 0)
    e1 = ok("reduce_echo", {"project": R, "id": ho, "level": "gentle"}, "reduce_echo gentle")
    o1 = next(o for o in pj(R)["edits"]["audioOverlays"] if o["id"] == ho)
    gentle = os.path.join(SCRATCH, "hall voice-echo-gentle.wav")
    check("reduce_echo makes a cleaned copy beside the recording and the layer plays it", os.path.realpath(o1["file"]) == os.path.realpath(gentle) and os.path.exists(gentle) and os.path.realpath(o1.get("origin", "")) == os.path.realpath(hall) and o1.get("echo") == "gentle", o1)
    check("the recording itself is not changed", hashlib.sha256(open(hall, "rb").read()).hexdigest() == before_hash)
    check("the cleaned copy is as long as the recording", float(probe(gentle)["format"]["duration"]) >= float(probe(hall)["format"]["duration"]) - 0.01, (probe(gentle)["format"], probe(hall)["format"]))
    tail = lambda f: volume(f, l1 + 0.15, 0.6)[0]
    check("the copy has less echo after a word", tail(hall) - tail(gentle) > 6, (tail(hall), tail(gentle)))
    check("its gain is raised by what the cleaning took off, so it sounds as loud as before", o1["gain"] >= g0 and o1.get("echoBoost", 0) >= 1 and abs(o1["gain"] - round(g0 * o1["echoBoost"], 3)) < 0.01 and e1.get("gainBefore") == g0, (o1, e1))
    check("the layer keeps its words while it plays the cleaned copy", hw > 0 and layer_words() == hw, (hw, layer_words()))
    made = os.path.getmtime(gentle)
    ok("reduce_echo", {"project": R, "id": ho, "level": "strong"}, "reduce_echo strong")
    o2 = next(o for o in pj(R)["edits"]["audioOverlays"] if o["id"] == ho)
    strong = os.path.join(SCRATCH, "hall voice-echo-strong.wav")
    check("strong plays its own copy, from the recording, its gain from the one before any cleaning", os.path.realpath(o2["file"]) == os.path.realpath(strong) and os.path.realpath(o2["origin"]) == os.path.realpath(hall) and abs(o2["gain"] - round(g0 * o2["echoBoost"], 3)) < 0.01, o2)
    check("strong takes off more than gentle", tail(strong) <= tail(gentle) + 0.5, (tail(gentle), tail(strong)))
    ok("reduce_echo", {"project": R, "id": ho, "level": "off"}, "reduce_echo off")
    o3 = next(o for o in pj(R)["edits"]["audioOverlays"] if o["id"] == ho)
    check("off plays the recording again with the gain it had", os.path.realpath(o3["file"]) == os.path.realpath(hall) and o3["gain"] == g0 and "echo" not in o3 and "echoBoost" not in o3, o3)
    ok("undo", {"project": R}, "undo reduce_echo off")
    check("undo brings the strong copy back", next(o for o in pj(R)["edits"]["audioOverlays"] if o["id"] == ho).get("echo") == "strong")
    ok("reduce_echo", {"project": R, "id": ho, "level": "gentle"}, "reduce_echo gentle again")
    check("the gentle copy made before is used again, not made twice", os.path.getmtime(gentle) == made)
    bad("reduce_echo", {"project": R, "id": ho, "level": "loud"}, "invalid_input", "reduce_echo with a level it does not have")
    bad("reduce_echo", {"project": R, "id": "o99", "level": "gentle"}, "not_found", "reduce_echo on no overlay")
    # The caption source (7 Dec 2026): auto, the clips' speech, or the voice over's words alone.
    cs = ok("get_project", {"project": R}).get("captionSource", {})
    check("get_project shows the caption source, auto following the voice over only when it covers half the reel", cs.get("mode") == "auto" and cs.get("follows") == ("voice" if cs.get("cover", 0) >= 0.5 else "all") and ho in cs.get("layers", []), cs)
    cap_text = lambda: " ".join(l["text"] for l in ok("get_caption_style", {"project": R, "lines": True}).get("lines", [])).lower()
    every = cap_text()
    v = ok("set_caption_source", {"project": R, "mode": "voice", "layer": ho}, "captions from the hall voice")
    vt = cap_text()
    check("voice captions show the voice over's words and none of the clips'", "hello" in vt and set(vt.replace(".", "").replace(",", "").split()) <= {"hello", "there"} and len(every) > len(vt), (vt, every))
    check("set_caption_source returns what it follows", v.get("captionSource", {}).get("follows") == "voice" and v["captionSource"].get("layers") == [ho], v)
    ok("set_caption_source", {"project": R, "mode": "clips"}, "captions from the clips")
    ct = cap_text()
    check("clips captions leave the voice over's words out", "hello" not in ct and len(ct) > 0, ct)
    ok("undo", {"project": R}, "undo the clips caption source")
    check("undo brings the voice over source back", ok("get_project", {"project": R})["captionSource"].get("mode") == "voice")
    ok("set_caption_source", {"project": R, "mode": "auto"}, "captions back to auto")
    check("auto shows every word heard again here", cap_text() == every or ok("get_project", {"project": R})["captionSource"]["follows"] == "voice")
    bad("set_caption_source", {"project": R, "mode": "clips", "layer": ho}, "invalid_input", "a layer goes only with voice")
    bad("set_caption_source", {"project": R, "mode": "voice", "layer": "o99"}, "not_found", "a voice layer that is not there")
    ok("delete_audio_overlay", {"project": R, "id": ho}, "the hall voice off again")
else:
    print("SKIP reduce_echo: no deep-filter at", DEEP_FILTER)
ok("delete_audio_overlay", {"project": R, "id": r3.get("created")}, "take the take off to record again over the rewrite")
r4 = ok("replace_audio", {"project": R, "path": take, "start": 1.0, "end": w6, "script": "four five six", "wait": True}, "record again over the rewrite")
check("a new take clears the caption rewrites inside it", r4.get("captionRewritesCleared") == 1 and not pj(R)["edits"].get("captionRewrites"), (r4, pj(R)["edits"].get("captionRewrites")))
# A take is laid in edit time with silence across the cuts in it, so cut words at its end are inside its stretch but not
# under it: picking them with the words after it records a take beside it, not over it (Sankalp, 21 Nov 2026).
ov4 = next((o for o in pj(R)["edits"]["audioOverlays"] if o["id"] == r4.get("created")), {})
E = ov4.get("start", 0) + ov4.get("duration", 0)
ok("cut_range", {"project": R, "start": round(E - 0.3, 3), "end": round(E + 0.5, 3), "approved": True}, "cut the end of the take and the pause after it")
r5 = ok("replace_audio", {"project": R, "path": take, "start": round(E - 0.2, 3), "end": round(6.0 + lens[2], 2), "script": "seven eight", "wait": True}, "a take picked from cut words inside the last take's stretch on to the words after it")
ids = [o["id"] for o in pj(R)["edits"]["audioOverlays"]]
check("the new take is laid beside the last one, not refused", r5.get("created") in ids and r4.get("created") in ids, (r5, ids))
bad("hide_captions", {"project": T}, "invalid_input", "hide_captions with no stretch")
ok("hide_captions", {"project": T, "start": 0, "end": 1.5}, "hide the captions at the start")
r = ok("add_text_layer", {"project": T, "text": "Big news\nToday", "whole": True, "font": "Inter", "weight": 800, "size": 120, "color": "#ffff00", "y": 540, "enter": "pop", "exit": "slide-left"}, "add_text_layer over the whole reel")
tid = r.get("created")
anims = ok("get_animations", {"project": T})["animations"]
ta = next((a for a in anims if a["id"] == tid), {})
check("add_text_layer adds a text kind on the Animation layer over the whole reel with its style and motions", ta.get("kind") == "text" and ta.get("start") == 0 and abs(ta.get("end", 0) - ok("get_project", {"project": T, "words": False})["editDuration"]) < 0.01 and ta.get("style", {}).get("size") == 120 and ta.get("enter") == "pop" and ta.get("exit") == "slide-left", ta)
r = ok("update_text_layer", {"project": T, "id": tid, "text": "HIRING NOW", "start": 0.5, "end": 3, "enter": "typewriter", "box": "line", "clear": ["weight"]}, "update_text_layer")
ta = next((a for a in ok("get_animations", {"project": T})["animations"] if a["id"] == tid), {})
check("update_text_layer changes the text, times, motion and style", ta.get("text") == "HIRING NOW" and ta.get("start") == 0.5 and ta.get("end") == 3 and ta.get("enter") == "typewriter" and ta["style"].get("box") == "line" and "weight" not in ta["style"] and ta["style"].get("size") == 120, ta)
bad("add_text_layer", {"project": T, "text": "x", "start": 1, "end": 1.2}, "invalid_animation", "a text layer shorter than half a second")
bad("add_text_layer", {"project": T, "text": "x", "start": 1, "end": 3, "enter": "spin"}, "invalid_input", "an enter motion that does not exist")
bad("update_text_layer", {"project": T, "id": "a99"}, "not_found", "update_text_layer of a layer that is not there")
r = ok("add_animation", {"project": T, "kind": "text", "start": 4, "end": 6, "text": "Through add_animation", "style": {"size": 70, "color": "#00ffff"}, "enter": "rise"}, "add_animation of kind text with a style")
ta = next((a for a in ok("get_animations", {"project": T})["animations"] if a["id"] == r.get("created")), {})
check("add_animation takes a text layer's style and motion too", ta.get("style", {}).get("color") == "#00ffff" and ta.get("enter") == "rise", ta)
res = export(T, path=f"{base}/text.mp4", title=False)
cyan = lambda f, t: sum(1 for p in [pixel(f, t, x, y) for x in range(200, 1100, 20) for y in range(300, 420, 12)] if p and p[0] < 90 and p[1] > 170 and p[2] > 170)
yel = band_yellow(f"{base}/text.mp4", 1.5, 300, 420, 1280)
check("the export draws the text layer in its colour where it sits", yel > 0.01, yel)
check("the export draws the second text layer only in its own span", cyan(f"{base}/text.mp4", 5.2) > 3 and cyan(f"{base}/text.mp4", 2) == 0, (cyan(f"{base}/text.mp4", 5.2), cyan(f"{base}/text.mp4", 2)))
hid, shown = band_dark(f"{base}/text.mp4", 0.6, 100, 170, 1280), band_dark(f"{base}/text.mp4", 2.2, 100, 170, 1280)
check("the captions are left out over a hidden stretch and drawn after it", hid < 0.01 and shown > 0.02, (hid, shown))
check("export title override off", res.get("title") is False, res)
# A text layer's line height in the export is the preview's (Sankalp, 9 and 10 Dec 2026: "it didn't respect the
# lineheight in export"): lines size x lineHeight apart in the reel's 1080 wide (1920 wide when landscape) units, the
# same as CSS line-height, at any frame size. Three lines of capitals, so the tops of the yellow bands are a line apart.
def yellow_tops(f, t, w, h):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", f, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    rows = [sum(1 for x in range(0, w, 2) if raw[(y * w + x) * 3] > 200 and raw[(y * w + x) * 3 + 1] > 200 and raw[(y * w + x) * 3 + 2] < 90) >= 3 for y in range(h)]
    tops = [y for y in range(1, h) if rows[y] and not any(rows[max(0, y - 6):y])]
    return tops
for src, w, h, lh in [("portrait.mp4", 720, 1280, 1.3), ("portrait.mp4", 720, 1280, 2.0), ("blue.mp4", 1280, 720, 1.3)]:
    LP = f"lines-{w}-{int(lh * 10)}"
    ok("create_project", {"path": f"{MEDIA}/{src}", "name": LP, "transcribe": False}, f"create a {w} wide project for the line height")
    ok("set_video_look", {"project": LP, "reset": True}, "line height: no look")
    ok("add_text_layer", {"project": LP, "text": "HHHH\nHHHH\nHHHH", "whole": True, "font": "Inter", "weight": 800, "size": 66, "lineHeight": lh, "color": "#ffff00", "strokeWidth": 0, "shadow": 0, "y": 600 if h > w else 400, "enter": "none", "exit": "none"}, f"a text layer of three lines, line height {lh}")
    export(LP, path=f"{base}/{LP}.mp4", title=False)
    tops = yellow_tops(f"{base}/{LP}.mp4", 1.0, w, h)
    want = 66 * (w / (1080 if h > w else 1920)) * lh
    pitch = [b - a for a, b in zip(tops, tops[1:])]
    check(f"the export's lines are size x lineHeight apart, {lh} at {w} by {h} ({want:.1f} px)", len(tops) == 3 and all(abs(x - want) <= 2 for x in pitch), (tops, pitch, want))

# Sound: voice gain via the tap, eq, music, speed
A = "audio"
ok("create_project", {"path": f"{MEDIA}/blue.mp4", "name": A, "transcribe": False}, "create audio project")
ok("set_video_look", {"project": A, "reset": True}, "audio: no look")
ok("set_voice_gain", {"project": A, "gain": 0}, "audio: silent voice")
export(A, path=f"{base}/silent.mp4")
m, _ = volume(f"{base}/silent.mp4")
check("voice gain 0 is silent", m < -80, m)
ok("set_voice_gain", {"project": A, "gain": 4}, "audio: loud voice")
export(A, path=f"{base}/loud.mp4")
m4, x4 = volume(f"{base}/loud.mp4")
check("voice gain 4 is louder (the tap runs in the export)", m4 > mean0 + 6, (mean0, m4))
check("the limiter holds the peaks", x4 <= -0.5, x4)
# 200 percent, the usual boost, and 1000 percent, the most (2 Nov 2026): each really louder, never clipping.
ok("set_voice_gain", {"project": A, "gain": 2}, "audio: voice at 200 percent")
export(A, path=f"{base}/loud2.mp4")
m2, x2 = volume(f"{base}/loud2.mp4")
ok("set_voice_gain", {"project": A, "gain": 10}, "audio: voice at 1000 percent")
export(A, path=f"{base}/loud10.mp4")
m10, x10 = volume(f"{base}/loud10.mp4")
check("voice gain 2 is about 6 dB louder", m2 > mean0 + 4, (mean0, m2))
check("voice gain 10 is louder still than 4", m10 > m4 + 2, (m4, m10))
check("the limiter holds the peaks at 200 and 1000 percent", x2 <= -0.5 and x10 <= -0.5, (x2, x10))
ok("set_voice_gain", {"project": A, "gain": 1}, "audio: voice back")
# Mute a stretch without cutting it (mute_range, 7 Dec 2026): the clip's own sound is silent there, the reel keeps its length,
# the stretch stays with its picture through a split, unmute takes a piece out of it, and each is one undo step.
len0 = ok("get_project", {"project": A})["editDuration"]
mr = ok("mute_range", {"project": A, "start": 1, "end": 2.5}, "mute_range 1 to 2.5")
gp = ok("get_project", {"project": A})
check("mute_range keeps the reel's length and lists the muted stretch", gp["editDuration"] == len0 and gp.get("mutes") == [{"s": 1, "e": 2.5}] and mr.get("clips") == ["c1"], (gp.get("mutes"), mr))
check("the plan's segment there is muted, the ones around it are not", [(round(g["outStart"], 2), round(g["outEnd"], 2), g.get("mute", False)) for g in gp["segments"]][:3] == [(0, 1, False), (1, 2.5, True), (2.5, round(len0, 2), False)], gp["segments"])
export(A, path=f"{base}/muted-range.mp4")
quiet, _ = volume(f"{base}/muted-range.mp4", 1.2, 1.1)
loud_before, _ = volume(f"{base}/muted-range.mp4", 0.2, 0.6)
loud_after, _ = volume(f"{base}/muted-range.mp4", 2.8, 0.8)
check("the export is silent over the muted stretch and plays around it", quiet < -80 and loud_before > mean0 - 3 and loud_after > mean0 - 3, (quiet, loud_before, loud_after, mean0))
check("the muted export is as long as the reel", abs(float(probe(f"{base}/muted-range.mp4")["format"]["duration"]) - len0) < 0.1)
ok("split_clip", {"project": A, "at": 2}, "split inside the muted stretch")
check("a split keeps the muted stretch over both clips", ok("get_project", {"project": A}).get("mutes") == [{"s": 1, "e": 2.5}], ok("get_project", {"project": A}).get("mutes"))
ok("undo", {"project": A}, "undo the split")
ok("mute_range", {"project": A, "start": 1.5, "end": 2, "muted": False}, "unmute a piece of it")
check("unmute takes the piece out of the muted stretch", ok("get_project", {"project": A}).get("mutes") == [{"s": 1, "e": 1.5}, {"s": 2, "e": 2.5}], ok("get_project", {"project": A}).get("mutes"))
ok("undo", {"project": A}, "undo the unmute")
check("undo brings the whole stretch back", ok("get_project", {"project": A}).get("mutes") == [{"s": 1, "e": 2.5}])
ok("undo", {"project": A}, "undo the mute")
check("undo of the mute leaves nothing muted and no clips stored", ok("get_project", {"project": A}).get("mutes") == [] and pj(A)["edits"].get("clips") is None, pj(A)["edits"].get("clips"))
bad("mute_range", {"project": A, "start": 2, "end": 2}, "invalid_range", "mute_range with no length")
bad("mute_range", {"project": A, "start": 50, "end": 60}, "invalid_time", "mute_range past the end")
# Where the sounds are (find_sounds, 9 Dec 2026: "keep the sound of the video me zipping up and then mute the rest"): a
# video with no transcript says a line from 0.3 s, then a zip like burst of noise from 4.5 to 4.95 s and a 0.15 s beep
# at 6.5 s, over a quiet room. Each is found in edit seconds, the speech as speech and the others as sounds, then the zip
# is kept and the rest muted around it.
slen = say("Hi, this is me getting ready for the day.", os.path.join(SCRATCH, "snd-speech.aiff"))
sfile = os.path.join(SCRATCH, "sounds.mp4")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x568:d=8:r=30", "-f", "lavfi", "-i", "anoisesrc=d=8:c=white:a=0.003:r=48000",
                "-i", os.path.join(SCRATCH, "snd-speech.aiff"), "-f", "lavfi", "-i", "anoisesrc=d=0.45:c=pink:a=0.6:r=48000", "-f", "lavfi", "-i", "sine=f=880:d=0.15:r=48000",
                "-filter_complex", "[2]aresample=48000,adelay=300|300,apad=whole_dur=8[s];[3]adelay=4500|4500,apad=whole_dur=8[z];[4]volume=0.5,adelay=6500|6500,apad=whole_dur=8[b];[1][s][z][b]amix=inputs=4:normalize=0[a]",
                "-map", "0", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "1", "-shortest", sfile], check=True)
ok("create_project", {"videos": [sfile], "name": "sounds", "transcribe": False}, "create_project for find_sounds")
fs = ok("find_sounds", {"project": "sounds", "step": 0.5}, "find_sounds on a line, a zip and a beep")
ev = fs.get("events", [])
heard = "speechDetector" not in fs # the speech detector runs where the transcriber's Python is
zp = [e for e in ev if abs(e["start"] - 4.5) < 0.15]
bp = [e for e in ev if abs(e["start"] - 6.5) < 0.1]
check("find_sounds finds the zip at 4.5 s, about half a second long, as a sound", len(zp) == 1 and abs(zp[0]["end"] - 4.95) < 0.15 and zp[0]["kind"] == ("sound" if heard else "sound or speech") and zp[0]["clip"] == "c1", ev)
check("find_sounds finds the 0.15 s beep at 6.5 s, as a sound", len(bp) == 1 and abs(bp[0]["length"] - 0.15) < 0.06 and bp[0]["kind"] == ("sound" if heard else "sound or speech"), ev)
check("find_sounds marks the line said before them as speech", not heard or (any(e["kind"] == "speech" and e["start"] < 1 for e in ev) and all(e["kind"] == "speech" for e in ev if e["end"] <= 0.3 + slen + 0.2)), ev)
check("find_sounds gives the loudness every step, loud at the zip and quiet after the beep", fs["envelope"]["step"] == 0.5 and len(fs["envelope"]["db"]) == 16 and fs["envelope"]["db"][9] > -30 and fs["envelope"]["db"][15] < -45, fs.get("envelope"))
check("find_sounds changes nothing in the reel", not pj("sounds")["edits"].get("clips") and past("sounds") == 0, past("sounds"))
if zp:
    ok("mute_range", {"project": "sounds", "start": 0, "end": zp[0]["start"]}, "mute up to the zip")
    ok("mute_range", {"project": "sounds", "start": zp[0]["end"], "end": 8}, "mute after the zip")
    fs2 = ok("find_sounds", {"project": "sounds", "envelope": False}, "find_sounds after muting around the zip")
    check("only the zip is left unmuted, and envelope false leaves the loudness out", [round(e["start"], 1) for e in fs2["events"] if not e.get("muted")] == [round(zp[0]["start"], 1)] and "envelope" not in fs2, fs2["events"])
fs3 = ok("find_sounds", {"project": "sounds", "from": 6, "to": 7, "envelope": False}, "find_sounds over one part")
check("from and to look at one part only", [round(e["start"], 1) for e in fs3["events"]] == [6.5], fs3["events"])
bad("find_sounds", {"project": "sounds", "from": 5, "to": 4}, "invalid_input", "find_sounds with to before from")
bad("find_sounds", {"project": "sounds", "clip": "c9"}, "not_found", "find_sounds of a clip the reel does not have")
ok("mute_clip_audio", {"project": A, "clip": "c1"}, "audio: mute the clip")
ok("add_audio_overlay", {"project": A, "path": f"{MEDIA}/tone8k.m4a", "start": 0, "transcribe": False, "sound": False}, "audio: 8 kHz overlay")
export(A, path=f"{base}/tone.mp4")
t0, _ = volume(f"{base}/tone.mp4", 0.5, 3)
ok("update_audio_overlay", {"project": A, "id": "o1", "treble": 12}, "audio: treble +12")
export(A, path=f"{base}/treble.mp4")
t12, _ = volume(f"{base}/treble.mp4", 0.5, 3)
check("treble +12 raises an 8 kHz tone", t12 > t0 + 6, (t0, t12))
ok("set_voice_eq", {"project": A, "treble": -12}, "audio: voice treble -12")
export(A, path=f"{base}/treble2.mp4")
t24, _ = volume(f"{base}/treble2.mp4", 0.5, 3)
check("voice eq lays on the overlay too", t24 < t12 - 6, (t12, t24))
ok("set_voice_eq", {"project": A, "treble": 0}, "audio: voice eq off")
ok("delete_audio_overlay", {"project": A, "id": "o1"}, "audio: no overlay")
ok("set_music", {"project": A, "track": "bed", "gain": 1, "fadeIn": 0, "fadeOut": 0}, "audio: music")
ok("set_speed", {"project": A, "speed": 2}, "audio: speed 2")
res = export(A, path=f"{base}/music.mp4")
p = probe(f"{base}/music.mp4")
mm, _ = volume(f"{base}/music.mp4", 0.5, 2)
check("music export is 4 s at speed 2", abs(float(p["format"]["duration"]) - 4) < 0.2, p["format"])
check("music plays over a muted clip", mm > -40 and res.get("music") is True, (mm, res))
ok("set_music", {"project": A, "mute": True}, "audio: music muted")
res = export(A, path=f"{base}/nomusic.mp4")
check("muted music is not mixed", res.get("music") is False, res)

# The busy project B exports too, with every layer on.
res = export(B, path=f"{base}/busy.mp4")
check("busy project exports", os.path.exists(f"{base}/busy.mp4") and res.get("seconds", 0) > 3, res)
ok("reveal_in_finder", {"project": B}, "reveal_in_finder last export")
ok("reveal_in_finder", {"reel": B, "url": f"{base}/busy.mp4"}, "reveal_in_finder by url")

# ---------------------------------------------------------------------------------------------------------------------
# Renaming last, since it moves folders
r = ok("rename_reel", {"project": "colour", "to": "colour-renamed"})
check("rename_reel moved the folder", os.path.exists(os.path.join(HOME, "colour-renamed.reel.json")) and r.get("from") == "colour", r)
bad("rename_reel", {"project": "colour-renamed", "to": B}, "exists", "rename_reel onto a taken name")
before_doc = json.load(open(os.path.join(HOME, "colour-renamed.reel.json")))
r = ok("rename_project", {"project": "colour-renamed", "title": "Colour Bars"})
check("rename_project still works", r.get("project") == "colour-bars", r)
after_doc = json.load(open(os.path.join(HOME, "colour-bars.reel.json")))
check("a rename copies the file whole before letting the old one go", not os.path.exists(os.path.join(HOME, "colour-renamed.reel.json")) and after_doc.get("name") == "colour-bars" and after_doc.get("history") == before_doc.get("history") and after_doc.get("animations") == before_doc.get("animations") and set(after_doc) == set(before_doc), sorted(after_doc))
rec = ok("get_project", {"project": "colour-bars", "words": False}).get("recorded", "")
check("get_project says when the video was recorded", re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$", rec) is not None, rec)

# Schema checks on a few more
bad("approve_cuts", {"project": B, "cuts": "x1"}, "invalid_input", "approve_cuts cuts must be a list")
bad("set_clip_title", {"project": B, "clip": "c1"}, "invalid_input", "set_clip_title needs visible")
bad("set_music", {"project": B, "gain": 2}, "invalid_input", "music gain 2 rejected")
bad("record_generation_cost", {"project": B, "items": [{"kind": "Bad Kind", "part": "x"}]}, "invalid_input", "cost kind pattern")
bad("list_comments", {"project": B, "status": "open"}, "invalid_input", "comment status enum")
bad("set_clip_look", {"project": B, "clip": "c1", "values": {"saturation": 1, "hue": 3}}, "invalid_input", "look values unknown key")
bad("get_project", {"project": "Bad Name"}, "invalid_input", "project name pattern")
bad("cut_range", {"project": B, "start": 1}, "invalid_input", "cut_range needs end")

# check_rules: the measurable rules of the rule books on the kept words (4 Nov 2026).
ok("create_project", {"path": os.path.join(MEDIA, "blue.mp4"), "name": "rules", "transcribe": False}, "rules: project")
rw = [("so", 0.2, 0.4), ("Today", 0.45, 0.7), ("i", 0.75, 0.85), ("want", 0.9, 1.1), ("um", 1.2, 1.4), ("three", 1.5, 1.8), ("the", 1.9, 2.0), ("the", 2.05, 2.15),
      ("back.", 2.2, 2.5), ("See", 3.5, 3.7), ("you", 3.75, 3.9), ("in", 3.95, 4.0), ("the", 4.05, 4.1), ("next", 4.15, 4.3), ("one.", 4.35, 4.6)]
json.dump([{"w": w, "s": a, "e": b} for w, a, b in rw], open(os.path.join(SCRATCH, "rules-words.json"), "w"))
ok("import_transcript", {"project": "rules", "path": os.path.join(SCRATCH, "rules-words.json")}, "rules: words")
r = ok("check_rules", {"project": "rules"})
kinds = r.get("byKind", {})
check("check_rules finds a lower case sentence start and a lower case I", kinds.get("capital") == 2 and sum(1 for f in r["findings"] if f["kind"] == "capital" and f.get("word") in (0, 2)) == 2, r)
check("check_rules finds the filler, the number and the word kept twice", kinds.get("filler") == 1 and kinds.get("number") == 1 and kinds.get("repeat") == 1, r)
check("check_rules finds the 1 s gap and the long tail", sum(1 for f in r["findings"] if f["kind"] == "gap" and f["start"] == 2.5) == 1 and any(f["kind"] == "gap" and "after the last word" in f["text"] for f in r["findings"]), r)
check("check_rules wants next one with an exclamation mark", any(f["kind"] == "punctuation" and "exclamation" in f["text"] for f in r["findings"]), r)
check("check_rules is not clean and names a fix for each", r.get("clean") is False and r.get("count") == len(r["findings"]) and all(f.get("fix") for f in r["findings"]), r)
ok("correct_word", {"project": "rules", "index": 0, "text": "So"}, "rules: capital So")
ok("cut_range", {"project": "rules", "start": 2.65, "end": 3.35, "approved": True}, "rules: cut the gap")
r = ok("check_rules", {"project": "rules"}, "check_rules after fixes")
check("a corrected capital and a cut gap leave check_rules", sum(1 for f in r["findings"] if f["kind"] == "capital") == 1 and not any(f["kind"] == "gap" and f["start"] == 2.5 for f in r["findings"]), r)
r = ok("check_rules", {"project": "rules", "maxGap": 2}, "check_rules with a longer gap")
check("check_rules takes maxGap", r.get("maxGap") == 2 and not any(f["kind"] == "gap" and "silence" in f["text"] for f in r["findings"]), r)

# resize_cut: the timeline's handles on a cut (4 Nov 2026).
def rcuts(): return [(c["start"], c["end"], c.get("pending")) for c in pj("rules")["edits"]["cuts"]]
h0 = past("rules")
r = ok("resize_cut", {"project": "rules", "at": 3.0, "start": 2.55, "end": 3.45}, "resize_cut longer")
check("resize_cut makes an approved cut longer in one undo step", (2.55, 3.45, None) in rcuts() and not any(c[0] == 2.65 for c in rcuts()) and past("rules") == h0 + 1 and r.get("pending") is False, (rcuts(), r))
ok("cut_range", {"project": "rules", "start": 5.0, "end": 5.6}, "rules: a cut waiting for approval")
ok("resize_cut", {"project": "rules", "at": 5.2, "start": 5.1, "end": 5.3}, "resize_cut shorter")
check("resize_cut makes a waiting cut shorter and it keeps waiting", (5.1, 5.3, True) in rcuts() and not any(c[0] == 5.0 for c in rcuts()), rcuts())
ok("delete_words", {"project": "rules", "indexes": [4]}, "rules: cut the filler as a word")
r = ok("resize_cut", {"project": "rules", "at": 1.3, "start": 1.15, "end": 1.45}, "resize_cut on a cut word")
check("resize_cut on a cut word gives its word back and cuts the new span, still waiting", 4 not in pj("rules")["edits"]["deleted"] and (1.15, 1.45, True) in rcuts(), (rcuts(), pj("rules")["edits"].get("deleted")))
bad("resize_cut", {"project": "rules", "at": 7.0, "start": 6.9, "end": 7.1}, "not_found", "resize_cut where there is no cut")
ok("undo", {"project": "rules"}, "undo resize_cut")
check("undo puts the cut word back as it was", 4 in pj("rules")["edits"]["deleted"], pj("rules")["edits"].get("deleted"))

untested = sorted(names - called)
# One file per project: a project saved in a chosen folder, taken off the list and added back by its path.
other = os.path.join(SCRATCH, "elsewhere")
os.makedirs(other, exist_ok=True)
r = ok("create_project", {"path": os.path.join(MEDIA, "test.mp4"), "name": "saved-elsewhere", "folder": other, "transcribe": False}, "create_project in a folder")
check("create_project saved one file in the folder", os.path.exists(os.path.join(other, "saved-elsewhere.reel.json")) and not os.path.exists(os.path.join(HOME, "saved-elsewhere.reel.json")), r)
ok("add_animation", {"project": "saved-elsewhere", "kind": "text-pop", "start": 1, "end": 2, "text": "Kept"}, "edit a project saved elsewhere")
r = ok("remove_project", {"project": "saved-elsewhere"})
listed = [p["name"] for p in ok("list_projects", {}, "list after remove")["projects"]]
check("remove_project took it off the list and kept the file", "saved-elsewhere" not in listed and os.path.exists(os.path.join(other, "saved-elsewhere.reel.json")), listed)
r = ok("add_project", {"path": os.path.join(other, "saved-elsewhere.reel.json")})
anims = ok("get_animations", {"project": "saved-elsewhere"}, "animations after add")["animations"]
check("add_project brought it back with its edits", r.get("project") == "saved-elsewhere" and len(anims) == 1 and anims[0].get("text") == "Kept", anims)
d = json.load(open(os.path.join(other, "saved-elsewhere.reel.json")))
check("everything is in the one file", "project" in d and "animations" in d and "history" in d and d["project"]["name"] == "saved-elsewhere", sorted(d))
bad("add_project", {"path": os.path.join(other, "nothing.reel.json")}, "not_found", "add_project of a missing file is refused")
# Moving a project's file to another folder: only the file moves, the video stays, the edits and the list follow it.
moved = os.path.join(SCRATCH, "moved here")
video_before = json.load(open(os.path.join(other, "saved-elsewhere.reel.json")))["project"]["main"]["file"]
r = ok("move_project", {"project": "saved-elsewhere", "folder": moved})
check("move_project moved only the project file", os.path.exists(os.path.join(moved, "saved-elsewhere.reel.json")) and not os.path.exists(os.path.join(other, "saved-elsewhere.reel.json")) and os.listdir(moved) == ["saved-elsewhere.reel.json"], r)
check("move_project returns the old and new paths", r.get("file", "").endswith("moved here/saved-elsewhere.reel.json") and r.get("previous", "").endswith("elsewhere/saved-elsewhere.reel.json"), r)
check("the video was not moved and the project still points at it", os.path.exists(video_before) and json.load(open(os.path.join(moved, "saved-elsewhere.reel.json")))["project"]["main"]["file"] == video_before, video_before)
listed = {p["name"]: p for p in ok("list_projects", {}, "list after move")["projects"]}
check("the list points at the new place", "saved-elsewhere" in listed and "moved here" in json.dumps(listed["saved-elsewhere"]), listed.get("saved-elsewhere"))
ok("add_animation", {"project": "saved-elsewhere", "kind": "text-pop", "start": 3, "end": 4, "text": "After move"}, "edit after move")
d = json.load(open(os.path.join(moved, "saved-elsewhere.reel.json")))
check("edits after the move land in the moved file", len(d["animations"]["animations"]) == 2 and not os.path.exists(os.path.join(other, "saved-elsewhere.reel.json")), d.get("animations"))
ok("undo", {"project": "saved-elsewhere"}, "undo after move")
check("undo works on the moved file", len(json.load(open(os.path.join(moved, "saved-elsewhere.reel.json")))["animations"]["animations"]) == 1)
r = ok("move_project", {"project": "saved-elsewhere", "folder": moved}, "move into the folder it is already in")
check("moving into the same folder changes nothing", r.get("file") == r.get("previous") and os.path.exists(os.path.join(moved, "saved-elsewhere.reel.json")), r)
open(os.path.join(other, "saved-elsewhere.reel.json"), "w").write("{}")
bad("move_project", {"project": "saved-elsewhere", "folder": other}, "exists", "move_project onto a taken file name is refused")
check("a refused move leaves the file where it was", os.path.exists(os.path.join(moved, "saved-elsewhere.reel.json")))
os.remove(os.path.join(other, "saved-elsewhere.reel.json"))
bad("move_project", {"project": "no-such-project", "folder": moved}, "not_found", "move_project of an unknown project")
# Any session opens a project file by its path in the app, and sees what the app has on screen.
r = ok("remove_project", {"project": "saved-elsewhere"}, "take the moved project off the list")
r = ok("open_in_app", {"path": os.path.join(moved, "saved-elsewhere.reel.json")}, "open_in_app by path")
listed = [p["name"] for p in ok("list_projects", {}, "list after open by path")["projects"]]
check("open_in_app by path puts the file on the list", r.get("project") == "saved-elsewhere" and r.get("file", "").endswith("moved here/saved-elsewhere.reel.json") and "saved-elsewhere" in listed, r)
bad("open_in_app", {}, "invalid_input", "open_in_app needs project or path")
bad("open_in_app", {"path": os.path.join(moved, "nothing.reel.json")}, "not_found", "open_in_app of a missing file")
state_file = os.path.join(HOME, ".app-state.json")
r = ok("get_app_state", {}, "get_app_state with the app closed")
check("get_app_state says the app is not open", r.get("running") is False, r)
json.dump({"pid": os.getpid(), "tabs": ["saved-elsewhere"], "project": "saved-elsewhere", "playhead": 2.5, "playing": False, "selectedWords": {"from": 1, "to": 2, "text": "hello there"}}, open(state_file, "w"))
r = ok("get_app_state", {}, "get_app_state with the app open")
check("get_app_state returns what is on screen", r.get("running") is True and r.get("project") == "saved-elsewhere" and r.get("playhead") == 2.5 and r.get("selectedWords", {}).get("text") == "hello there" and "pid" not in r, r)
json.dump({"pid": 999999, "project": "saved-elsewhere"}, open(state_file, "w"))
r = ok("get_app_state", {}, "get_app_state after the app died")
check("a state left by a quit app is ignored", r.get("running") is False, r)
os.remove(state_file)
# Rule books: the _rules folder by default, any folder through rulesDir in settings.json, read fresh on every call.
r = ok("get_rules", {}, "get_rules with no rule books")
check("get_rules reads the default _rules folder, empty at first", r.get("count") == 0 and r.get("default") is True and r.get("folder", "").endswith("/_rules") and os.path.isdir(os.path.join(HOME, "_rules")), r)
rules = os.path.join(HOME, "_rules")
os.makedirs(os.path.join(rules, "voice"), exist_ok=True)
open(os.path.join(rules, "b-cuts.md"), "w").write("# Cuts\nCut every um.")
open(os.path.join(rules, "a-captions.txt"), "w").write("Captions stay low.")
open(os.path.join(rules, "voice", "tone.markdown"), "w").write("Keep it warm.")
open(os.path.join(rules, "notes.png"), "w").write("not a rule")
open(os.path.join(rules, ".hidden.md"), "w").write("hidden")
r = ok("get_rules", {}, "get_rules with rule books")
check("get_rules reads md, txt and markdown, subfolders too, in order, and skips other and hidden files", [b["name"] for b in r.get("books", [])] == ["a-captions.txt", "b-cuts.md", "voice/tone.markdown"] and r["books"][1]["text"] == "# Cuts\nCut every um.", r)
mine = os.path.join(SCRATCH, "my rules")
os.makedirs(mine, exist_ok=True)
open(os.path.join(mine, "only.md"), "w").write("Mine.")
settings_path = os.path.join(HOME, "settings.json")
settings = json.load(open(settings_path)) if os.path.exists(settings_path) else {}
json.dump(dict(settings, rulesDir=mine, keep="this"), open(settings_path, "w"))
r = ok("get_rules", {}, "get_rules from a picked folder")
check("get_rules follows rulesDir in settings.json", r.get("default") is False and r.get("folder") == mine and [b["name"] for b in r.get("books", [])] == ["only.md"], r)
open(os.path.join(mine, "second.md"), "w").write("Added later.")
r = ok("get_rules", {}, "get_rules after a rule book is added")
check("get_rules reads the folder again on every call", r.get("count") == 2, r)
# Each project keeps its own rules folder; a new project starts with the folder saved last.
r = ok("create_project", {"path": os.path.join(MEDIA, "test.mp4"), "name": "rules-new", "transcribe": False}, "create a project after picking a rules folder")
check("a new project starts with the rules folder saved last", doc("rules-new")["project"].get("rulesDir") == mine, doc("rules-new")["project"].get("rulesDir"))
r = ok("get_rules", {"project": "rules-new"}, "get_rules for a project")
check("get_rules reads the project's own folder", r.get("folder") == mine and r.get("count") == 2, r)
other_rules = os.path.join(SCRATCH, "other rules")
os.makedirs(other_rules, exist_ok=True)
open(os.path.join(other_rules, "x.md"), "w").write("Other.")
r = ok("set_rules_folder", {"project": B, "folder": other_rules}, "set_rules_folder for one project")
check("set_rules_folder sets the project's folder and the one saved last", r.get("folder") == other_rules and r.get("last") == other_rules and pj(B).get("rulesDir") == other_rules and json.load(open(settings_path)).get("rulesDir") == other_rules and json.load(open(settings_path)).get("keep") == "this", r)
r = ok("get_rules", {"project": "rules-new"}, "get_rules for the other project after the change")
check("a project keeps its own folder when another project changes", r.get("folder") == mine, r)
r = ok("get_rules", {"project": B}, "get_rules for the changed project")
check("get_rules follows the changed project", [b["name"] for b in r.get("books", [])] == ["x.md"], r)
r = ok("set_rules_folder", {"project": B}, "set_rules_folder back to the default")
check("set_rules_folder without folder goes back to _rules", pj(B).get("rulesDir", "").endswith("/_rules") and r.get("count") == 3 and "rulesDir" not in json.load(open(settings_path)), r)
bad("set_rules_folder", {"project": B, "folder": os.path.join(SCRATCH, "no such folder")}, "not_found", "set_rules_folder of a missing folder")
# Writing rule books (2 Nov 2026): a new book, a whole new text, a part changed, and a project's own folder.
r = ok("write_rule_book", {"project": B, "name": "pace", "text": "Keep it quick."}, "write_rule_book makes a new book")
pace = os.path.join(rules, "pace.md")
check("write_rule_book writes a new .md into the project's folder and names the projects sharing it", r.get("created") is True and r.get("name") == "pace.md" and open(pace).read() == "Keep it quick.\n" and "pace.md" in r.get("books", []) and len(r.get("sharedWith", [])) > 0 and B not in r.get("sharedWith", []) and "previous" not in r, r)
r = ok("write_rule_book", {"project": B, "name": "pace.md", "text": "Keep it brisk and warm."}, "write_rule_book replaces a book")
check("write_rule_book keeps the text it had in .previous", r.get("created") is False and open(pace).read() == "Keep it brisk and warm.\n" and os.path.exists(r.get("previous", "")) and "/.previous/" in r.get("previous", "") and open(r["previous"]).read() == "Keep it quick.\n", r)
for name in ["../x.md", "/abs.md", ".hidden.md", "notes.png", "voice/../x.md"]:
    bad("write_rule_book", {"project": B, "name": name, "text": "x"}, "invalid_input", "write_rule_book refuses the name " + name)
r = ok("edit_rule_book", {"project": B, "name": "pace.md", "old": "brisk", "new": "lively"}, "edit_rule_book changes a part")
check("edit_rule_book replaces the exact text once", r.get("replaced") == 1 and open(pace).read() == "Keep it lively and warm.\n" and os.path.exists(r.get("previous", "")), r)
bad("edit_rule_book", {"project": B, "name": "pace.md", "old": "no such text", "new": "x"}, "not_found", "edit_rule_book of text not in the book")
bad("edit_rule_book", {"project": B, "name": "missing.md", "old": "a", "new": "b"}, "not_found", "edit_rule_book of a missing book")
bad("edit_rule_book", {"project": B, "name": "pace.md", "old": "e", "new": "E"}, "ambiguous", "edit_rule_book of text found more than once")
r = ok("edit_rule_book", {"project": B, "name": "pace.md", "old": "e", "new": "E", "all": True}, "edit_rule_book with all")
check("edit_rule_book with all replaces every one", r.get("replaced") == 3 and open(pace).read() == "KEEp it livEly and warm.\n", r)
r = ok("get_rules", {"project": B}, "get_rules after writing rule books")
check("the kept texts in .previous are not read as rule books", [b["name"] for b in r.get("books", [])] == ["a-captions.txt", "b-cuts.md", "pace.md", "voice/tone.markdown"], r)
r = ok("make_project_rules_folder", {"project": B}, "make_project_rules_folder")
own = r.get("folder", "")
check("make_project_rules_folder gives the project its own folder with copies of its rule books", own.endswith("/_rules-by-project/" + B) and sorted(r.get("copied", [])) == ["a-captions.txt", "b-cuts.md", "pace.md", "voice/tone.markdown"] and pj(B).get("rulesDir") == own and r.get("sharedWith") == [] and r.get("already") is False, r)
check("the folder new projects start with is not changed", "rulesDir" not in json.load(open(settings_path)), json.load(open(settings_path)))
r = ok("write_rule_book", {"project": B, "name": "only-this-one.md", "text": "Only for this project."}, "write_rule_book into the project's own folder")
check("a rule book written into a project's own folder", r.get("folder") == own and os.path.exists(os.path.join(own, "only-this-one.md")) and r.get("sharedWith") == [], r)
r = ok("get_rules", {}, "get_rules of the shared folder after a project's own book")
check("a project's own rule book reaches no other project", "only-this-one.md" not in [b["name"] for b in r.get("books", [])] and "pace.md" in [b["name"] for b in r.get("books", [])], r)
r = ok("make_project_rules_folder", {"project": B}, "make_project_rules_folder again")
check("a project that has its own folder keeps it", r.get("already") is True and r.get("folder") == own and "only-this-one.md" in r.get("books", []), r)
r = ok("make_project_rules_folder", {"project": "rules-new", "copy": False}, "make_project_rules_folder empty")
check("make_project_rules_folder with copy false starts empty", r.get("books") == [] and r.get("copied") == [] and pj("rules-new").get("rulesDir", "").endswith("/_rules-by-project/rules-new"), r)
r = ok("delete_rule_book", {"project": B, "name": "pace.md"}, "delete_rule_book")
check("delete_rule_book takes the book out and keeps its text in .previous", r.get("deleted") is True and "pace.md" not in r.get("books", []) and not os.path.exists(os.path.join(own, "pace.md")) and open(r.get("previous", "")).read() == "KEEp it livEly and warm.\n" and r.get("sharedWith") == [], r)
check("a book deleted from a project's own folder stays in the shared one", os.path.exists(pace), pace)
bad("delete_rule_book", {"project": B, "name": "pace.md"}, "not_found", "delete_rule_book of a book that is not there")
bad("delete_rule_book", {"project": B, "name": "../_rules/pace.md"}, "invalid_input", "delete_rule_book outside the rules folder")
r = ok("write_rule_book", {"name": "for-new-projects.md", "text": "Default rules."}, "write_rule_book without project")
check("write_rule_book without project writes into the folder new projects start with", r.get("folder", "").endswith("/_rules") and os.path.exists(os.path.join(rules, "for-new-projects.md")), r)
# A reel of several videos, arranged by the agent (2 Nov 2026).
r = ok("create_project", {"videos": [os.path.join(MEDIA, "test.mp4"), os.path.join(MEDIA, "blue.mp4")], "order": "given", "name": "multi", "transcribe": False}, "create_project from several videos")
check("several videos become one project, the first its own video and the others clips after it", [c["source"] for c in r["state"]["clips"]] == ["main", "s1"] and r["state"]["sources"][1]["file"].endswith("blue.mp4"), r.get("state", {}).get("clips"))
bad("create_project", {"transcribe": False}, "invalid_input", "create_project needs path or videos")
ok("import_transcript", {"project": "multi", "path": os.path.join(SCRATCH, "words.json")}, "multi: words")
r = ok("get_paragraphs", {"project": "multi"}, "get_paragraphs of a reel of several videos")
check("get_paragraphs names each paragraph's clip and video", r["paragraphs"][0]["clip"] == "c1" and r["paragraphs"][0]["source"] == "main" and r["paragraphs"][0]["video"] == "test.mp4" and r.get("clips") == 2, r)
d0 = ok("get_project", {"project": "multi", "words": False})["editDuration"]
bad("move_range", {"project": "multi", "start": 1, "end": 2, "to": 1.5}, "invalid_range", "move_range refuses a place inside the part")
h0 = past("multi")
r = ok("move_range", {"project": "multi", "start": 1, "end": 2, "to": 5})
check("move_range puts the part where it was asked, keeping the length", r.get("to") == 4 and r.get("end") == 5 and ok("get_project", {"project": "multi", "words": False})["editDuration"] == d0, r)
check("move_range shows where the part landed", json.load(open(os.path.join(HOME, "_cache", "multi", "focus.json")))["action"].startswith("Moving 0:01 to 0:02"), None)
w = ok("get_words", {"project": "multi", "from": 4, "limit": 1}, "get_words after a move")
check("the moved words play at their new place", w.get("text", "").startswith("2 4.05 4.45 three"), w.get("text"))
check("move_range is one undo step", past("multi") == h0 + 1, past("multi"))
ok("undo", {"project": "multi"}, "undo the move")
w = ok("get_words", {"project": "multi", "from": 1, "limit": 1}, "get_words after undoing the move")
check("undo puts the part back", w.get("text", "").startswith("2 1.05 1.45 three"), w.get("text"))
r = ok("insert_clip", {"project": "multi", "video": "main", "in": 0, "out": 1, "at": 3})
check("insert_clip puts a part of the video in at the time asked", r.get("start") == 3 and r.get("end") == 4 and ok("get_project", {"project": "multi", "words": False})["editDuration"] == d0 + 1, r)
check("insert_clip names the video it places", json.load(open(os.path.join(HOME, "_cache", "multi", "focus.json")))["action"] == "Placing 0:00 to 0:01 of test.mp4 here", None)
r = ok("insert_clip", {"project": "multi", "video": os.path.join(MEDIA, "blue.mp4"), "in": 0, "out": 0.5, "at": 0}, "insert_clip of another video by its path")
check("a video already in the project is used again, not added twice", len(ok("get_project", {"project": "multi", "words": False})["sources"]) == 2 and r.get("start") == 0, r)
r = ok("get_words", {"project": "multi", "video": "main", "limit": 3}, "get_words of one video")
check("get_words with video lists its own words and where the reel plays them", r.get("text", "").split("\n")[0].startswith("0 0.05 0.45 one [in the reel at") and r.get("file") == "test.mp4", r)
bad("get_words", {"project": "multi", "video": "s9"}, "not_found", "get_words of a video the project does not have")
# Transcribing every video (2 Nov 2026): a first video with no sound does not stop the others, and WhisperX's own
# output is read from its file, not looked for in the project's document ("has no words").
ok("create_project", {"videos": [os.path.join(MEDIA, "silent.mp4"), os.path.join(MEDIA, "test.mp4")], "order": "given", "name": "silent-first", "transcribe": False}, "create_project, the first video silent")
r = ok("transcribe", {"project": "silent-first", "wait": True}, "transcribe every video, the first silent")
# The test video has no real speech, so WhisperX hears none or a word it makes up, and how many varies from run to run:
# what is checked is that it went on past the silent first video and kept what it heard, not how much.
check("transcribe goes on to the videos after a silent first one", r.get("done") == ["test.mp4"] and r.get("failed") == [] and r.get("words", -1) >= 0, r)
check("the words of the added video are kept in the project's file", len(doc("silent-first").get("words", {})) == 1, list(doc("silent-first").get("words", {}).keys()))
check("transcribe leaves no working files behind", not [f for f in os.listdir(os.path.join(HOME, "_cache", "silent-first", "media")) if f.startswith(("whisperx-", "audio-"))], os.listdir(os.path.join(HOME, "_cache", "silent-first", "media")))
check("get_status says how many words came from which videos", "words from 1 of 1 video" in ok("get_status", {"project": "silent-first"}).get("message", ""), ok("get_status", {"project": "silent-first"}))
if any(len(v.get("words", [])) for v in doc("silent-first").get("words", {}).values()):
    r = ok("get_words", {"project": "silent-first", "video": "s1", "limit": 3}, "get_words of the transcribed video")
    check("the added video's words are read", r.get("file") == "test.mp4" and len(r.get("text", "")) > 0, r)
bad("transcribe", {"project": "silent-first", "wait": True}, "no_audio", "transcribe again when the silent video is all that is left")
# Who edited a project, kept in the app's folder for it.
ed = json.load(open(os.path.join(HOME, "_cache", B, "editors.json")))
check("the edits are recorded with who made them", len(ed) >= 1 and ed[0]["edits"] >= 1 and ed[0]["who"] and ed[0]["lastTool"], ed)
json.dump(settings, open(settings_path, "w"))
untested = sorted(names - called)
check("every tool was called", not untested, untested)
proc.stdin.close()
proc.wait(timeout=10)
fails = [r for r in results if not r[1]]
print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed of {len(results)}")
for f in fails:
    print("  FAIL", f[0], str(f[2])[:300])
