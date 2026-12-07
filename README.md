# Pondside Office — a Herdr Layout & Top Strip Dashboard

A [Herdr](https://herdr.dev) layout (`layouts/mission.json`) centered on **Pondside Office**, where your coding agents live as small animals by a pond. Working agents swim, agents that need you stand on the shore and call, idle ones stand still and fall asleep after a while. Click one to jump to its agent.

Beside the pond, the **Top Strip Dashboard** includes a left-side toggle/reorder rail (`strip-rail`), header drag-and-drop reordering across strip panels, proportional `weight` resizing, `ko`/`en` language sync, and one-click **Control Tower** (`top ↔ right`) docking.

코딩 에이전트를 길밖의 마을(Gilbak Village) 동물 캐릭터로 보여주는 Herdr 레이아웃입니다. 일하는 에이전트는 연못에서 헤엄치고, 승인 대기·완료는 물가에서 ❗ / ✓, 유휴는 가만히 서 있다가 5분 뒤 눕습니다. 클릭하면 그 에이전트로 이동합니다.

**상단 대시보드 스트립(`layouts/mission.json`)**과 **상단 창 컨트롤 레일(`strip-rail`)**을 포함하여, 각 상단 창을 체크박스로 켜고 끄거나 헤더 그립(`⋮⋮`)으로 직접 끌어서 순서를 바꾸고, [Control Tower](https://github.com/stardino2lab/herdr-control-tower)를 우측 풀 높이 ↔ 상단 스트립으로 원클릭 전환할 수 있습니다.

![Pondside Office](preview.png)

| Agent | Animal |
|---|---|
| working | swims around the pond |
| blocked | stands on the shore under a pulsing `!` |
| done | stands on the shore under a `✓` |
| idle | stands still at its place |
| idle for 5 minutes | lies down, `zZz` |

## What's included

| Path | Description |
|---|---|
| `mods/herdr-office/` | Pondside Office pond view (with top-left drag grip when placed in `top-strip`, top-right low-power Lite mode toggle, wider name tags `space · pane`) |
| `mods/strip-rail/` | Collapsible left-side checkbox rail inside `top-strip` — toggle each panel on/off, drag to reorder, show/hide all, and switch Control Tower `top ↔ right` |
| `mods/git-board/` | Live Git branch & dirty status board for open spaces (with header drag grip & `ko`/`en` sync) |
| `mods/sys-ports/` | Local/remote CPU & RAM + active dev ports with Open/Kill actions (with header drag grip & `ko`/`en` sync) |
| `mods/ai-usage/` | 5h / weekly quota gauges for Claude Code, Codex, and Antigravity (with header drag grip & `ko`/`en` sync) |
| `mods/control-tower/` | Live agent Control Tower with approve/deny, auto-approve, prompt bar, header `↑` / `→` (`top ↔ right`) dock toggle, and header drag grip when docked on top |
| `layouts/mission.json` | Complete Top Strip dashboard layout with `weight`-based proportional resizing (`hover: accent` dividers) and Control Tower docking |

> Clicking the `한` / `EN` button in the `strip-rail` header switches all strip panels and Control Tower between Korean and English together, falling back to your OS locale by default.

## Install

### Option 1: Full Layout (`mission.json` + Top Strip Dashboard + Control Tower)
1. Copy `mods/herdr-office/`, `mods/strip-rail/`, `mods/git-board/`, `mods/sys-ports/`, `mods/ai-usage/`, and `mods/control-tower/` into `~/.config/herdr-app/mods/`.
2. Copy `layouts/mission.json` into `~/.config/herdr-app/layouts/`.
3. Switch layout via `ctrl-shift-l` or `herdr-app do layout.switch '{"name":"mission"}'`.

### Option 2: Pondside Office mod only
1. Copy `mods/herdr-office/` into `~/.config/herdr-app/mods/`. Herdr docks it at the bottom of the window.
2. To put it somewhere else, move its block in a layout of your own (`~/.config/herdr-app/layouts/<name>.json`). It adapts to the block's size: a wide block has the pond on the left, a tall one on top.

Or point your agent at this repo: `RECIPE.md` is the full brief.

## Before you add it

- `herdr-office` and `strip-rail` run no external programs, make no network calls, and read or write no files. They only read Herdr's live state and issue Herdr layout/focus commands.
- Companion panels (`git-board`, `sys-ports`, `ai-usage`) run local CLI checks (`git`, port/process probes, usage files) when enabled.
- Built to stay light: the animation is animated WebP played by Herdr and native transitions; `herdr-office`'s one timer redraws only when an animal starts or stops doing something. About 1 MB of art.
- Four animals (rabbit, dog, fox, cat). With more agents than that, some look alike.

## Develop

```sh
npm test
```

```sh
herdr-app check mods/herdr-office
herdr-app check mods/strip-rail
herdr-app check mods/git-board
herdr-app check mods/sys-ports
herdr-app check mods/ai-usage
herdr-app check mods/control-tower
```

The rules (`office.js`) are plain JavaScript with no Herdr imports, so the tests run under Node without Herdr.

The art is cut from Blender-rendered sprite sheets by `tools/build_sprites.py` (needs Pillow):

```sh
python tools/build_sprites.py <sheets folder> mods/herdr-office/art
```

## License

The code is MIT. The character art under `mods/herdr-office/art/` is from Gilbak Village (길밖의 마을), modeled and rendered by the author, and is not: you may use it as part of this mod, but not elsewhere. See [LICENSE](LICENSE).
