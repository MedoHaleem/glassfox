# GlassFox

A Liquid Glass theme for Firefox on Windows 11. Tabs, the address bar, menus, sidebars, and Firefox's own pages get translucent glass surfaces, with light along the edges that follows your pointer.

It works together with [Second Sidebar for Firefox](https://github.com/aminought/firefox-second-sidebar), so its rail, web panels, and popups get the same glass look.

## What you need

| | |
| :--- | :--- |
| **Windows 11** | The see-through window uses Windows' own Mica and Acrylic effects. Turn on *Settings > Personalization > Colors > Transparency effects*. |
| **Firefox 162 or newer** | Built for the Nova design in Firefox 162 and tested on 163. A later Firefox update can break parts of any theme like this one. |
| **[Node.js](https://nodejs.org/)** | Only for the install script. You can also [install by hand](#install-by-hand). |
| **[fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig)** (optional) | Needed for the moving effects and for Second Sidebar. Without it you still get the glass look. |

## Install

### 1. Add fx-autoconfig (optional)

Follow the [fx-autoconfig install steps](https://github.com/MrOtherGuy/fx-autoconfig#install). It lets Firefox run scripts from your profile folder. Read the warning on its page first: other programs on your computer could use the same door.

Skip this step if you only want the glass look.

### 2. Get GlassFox

```powershell
git clone https://github.com/MedoHaleem/glassfox.git GlassFox
```

```powershell
cd GlassFox
```

### 3. Check what will change

> [!IMPORTANT]
> GlassFox replaces `userChrome.css` and `userContent.css` in your profile's `chrome` folder. If you already have your own, save a copy first.
>
> It also changes some Firefox settings that are not about looks. See [Other settings it changes](#other-settings-it-changes), and delete the lines you don't want from `user-glass.js` before you install.

This lists every change without making any:

```powershell
node scripts/sync-profile.mjs --dry-run
```

If you have more than one Firefox profile, the script lists them and asks you to choose. Open `about:support` in Firefox to see your **Profile Folder**, then add it to each command:

```powershell
node scripts/sync-profile.mjs --dry-run --profile "C:\path\to\your\profile"
```

To avoid typing it every time, save that path in a file named `.glassfox-profile` in the GlassFox folder.

### 4. Install

```powershell
node scripts/sync-profile.mjs
```

Restart Firefox. If the moving effects don't appear, open `about:support`, choose **Clear startup cache**, and let Firefox restart.

The script leaves fx-autoconfig, Second Sidebar, and your other scripts alone. It adds its settings to `user.js` in one marked block, and saves a backup of `user.js` before each change.

| Option | What it does |
| :--- | :--- |
| `--dry-run` | Lists the changes without making them. |
| `--profile <folder>` | Uses this Firefox profile. |
| `--no-js` | Skips the scripts for the moving effects. |
| `--no-userjs` | Leaves `user.js` alone. You then have to set the options below yourself. |
| `--uninstall` | Removes GlassFox. See [Uninstall](#uninstall). |

### Install by hand

1. Open `about:support` in Firefox and click **Open Folder** next to **Profile Folder**.
2. Copy the contents of GlassFox's `chrome` folder into the `chrome` folder there. Create that folder if it doesn't exist. Leave out `JS` if you don't use fx-autoconfig.
3. Copy the lines from `user-glass.js` to the end of `user.js` in the profile folder. Create that file if it doesn't exist.
4. Restart Firefox.

### Update

```powershell
git pull
```

```powershell
node scripts/sync-profile.mjs
```

Then restart Firefox.

### Uninstall

```powershell
node scripts/sync-profile.mjs --uninstall
```

This removes the GlassFox files and its block in `user.js`. Firefox remembers settings it has already read, so to undo those too, open `about:config`, search for each name in `user-glass.js`, and reset it.

## Use it with Second Sidebar

GlassFox includes styles for [Second Sidebar](https://github.com/aminought/firefox-second-sidebar), in `chrome/sidebars.css`:

- the button rail, both inline and as an overlay
- pinned and floating web panels, with their toolbar
- its popups, tooltips, sound icons, and notification badges

There is nothing to turn on, and you can install the two in either order:

1. Install fx-autoconfig.
2. Install Second Sidebar with [its own steps](https://github.com/aminought/firefox-second-sidebar#installation).
3. Install GlassFox.

The GlassFox script never touches Second Sidebar's files, including when you update or uninstall.

**Known problem:** in a test on Firefox 163, the Customize Toolbar page failed with Second Sidebar installed. Second Sidebar replaces that part of Firefox with its own copy, and the copy gave an error. If this happens to you, look for a Second Sidebar update.

## Options

Open `about:config`, search for `user.glass`, and switch an option. The change shows right away, but only lasts until you restart, because `user.js` sets the values again each time Firefox starts. To keep a change, edit `user-glass.js`, run the install script again, and restart.

### Glass style

Turn on one at a time. With all of them off you get the standard Liquid Glass look.

| Setting | Set to | What it does |
| :--- | :--- | :--- |
| `user.glass.frosted-preset` | `true` | Matte frosted glass with more tint. |
| `user.glass.clear-preset` | `false` | Clearer glass with less tint and brighter edges. |
| `user.glass.no-blur` | `false` | Turns off the blur, and makes floating surfaces almost solid so text stays readable. |
| `user.glass.solid-mode` | `false` | Solid surfaces, with no transparency or blur. |

### Effects

| Setting | Set to | What it does | Needs fx-autoconfig |
| :--- | :--- | :--- | :---: |
| `user.glass.specular-pointer` | `true` | Light on the glass edges follows your pointer. | Yes |
| `user.glass.tab-lens` | `true` | A magnifying lens slides to the tab you switch to. Press and hold the current tab to lift it. | Yes |
| `user.glass.hover-pill` | `true` | One highlight glides between tabs, address bar results, and menu rows. | Yes |
| `user.glass.adaptive` | `true` | The find bar, link preview, and address bar results adjust their tint to the page behind them. | Yes |
| `user.glass.toolbar-capsules` | `false` | Draws one shared glass capsule behind neighbouring toolbar buttons. | Yes |
| `user.glass.open-motion` | `true` | Address bar results, the find bar, and panels spring open. | No |

For the adaptive tint, GlassFox reads a tiny picture of the page, about 50 pixels wide, while one of those surfaces is open. It stays in memory and is never saved or sent.

### Window background

Change these in `user-glass.js`, run the install script again, and restart.

| Setting | Set to | Values |
| :--- | :--- | :--- |
| `widget.windows.mica` | `true` | Turns the see-through window on or off. |
| `widget.windows.mica.toplevel-backdrop` | `2` | `0` automatic, `1` Mica, `2` Acrylic, `3` Mica Alt |
| `widget.windows.mica.popups` | `1` | `0` off, `1` always Acrylic, `2` automatic |

### Smooth corners

`layout.css.corner-shape.enabled` is set to `true` for Apple-style corners. Firefox 163 ships with this turned off because it is unfinished. Turning it on also lets websites use it, so a site may look different or detect it. For normal round corners, set it to `false` in `user-glass.js`, run the install script again, and restart.

### Accessibility

GlassFox follows your Windows settings. Turning off animations stops the motion. Turning off transparency effects, or using more contrast or a contrast theme, gives you solid surfaces.

## Other settings it changes

`user-glass.js` also holds some personal choices that the theme doesn't need. Delete any you don't want before you install.

| Group | What it does |
| :--- | :--- |
| New tab page | Turns on wallpapers, including your own. |
| Privacy | Turns off usage reporting, turns on HTTPS-Only Mode, and turns on fingerprinting protection. |
| AI features | Blocks Firefox's AI features, except translations. |
| Scrolling | Makes scrolling springy, and changes how far each wheel step goes. |
| Performance | Saves your session once a minute, and compiles scripts sooner. |

### Firefox policies (optional)

`policies/policies.json` is separate, and the normal install never uses it. It applies to **every** profile of that Firefox: it turns off telemetry and studies, locks the AI features off except translations, sets strict tracking protection, and picks filter lists for uBlock Origin.

Installing it **replaces any `policies.json` you already have, without a backup**, and `--uninstall` deletes the file. Look first with:

```powershell
node scripts/sync-policies.mjs --dry-run
```

Then install it. Windows asks for administrator permission:

```powershell
node scripts/sync-policies.mjs --elevate
```

## For developers

| Path | What it is |
| :--- | :--- |
| `chrome/userChrome.css` | Loads all the styles for the browser window. |
| `chrome/glass-tokens.css` | Colors, blur, corners, shadows, and motion shared by every surface. |
| `chrome/os-backdrop.css` | The see-through window. |
| `chrome/tabs-and-chrome.css` | Tabs, toolbars, tab groups, and Split View. |
| `chrome/overlays-and-popups.css` | Address bar results, find bar, menus, panels, link preview, notification bars, and dialogs. |
| `chrome/sidebars.css` | Firefox's sidebar and Second Sidebar. |
| `chrome/smooth-corners.css` | Smooth corners. |
| `chrome/userContent.css` | New tab, private browsing, settings, add-ons, and `about:config` pages. |
| `chrome/JS/` | The scripts for the moving effects. |
| `scripts/` | Install, check, and inspection tools. None of them need extra packages. |
| `wiki/` | Dated notes on design decisions and Firefox internals. |

File names, the block in `user.js`, and the notes still use the project's earlier name, Nova Glass.

Check the styles and run the tests:

```powershell
node scripts/check.mjs
```

```powershell
node --test scripts/test-scripts.mjs
```

Search the styles inside your installed Firefox:

```powershell
node scripts/omni-inspect.mjs grep browser "urlbar-joint-background" --path "\.css$"
```

To edit live, set `devtools.chrome.enabled` and `devtools.debugger.remote-enabled` to `true`, then open the Browser Toolbox with `Ctrl + Alt + Shift + I`. Read [CODING_STANDARDS.md](CODING_STANDARDS.md) before changing styles.

## Credits

- [FoxOne](https://github.com/Firnschnee/FoxOne) by Firnschnee, where this project started
- [liquid-glass](https://github.com/unzoid/liquid-glass) by unzoid, for motion and lighting values
- [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) by MrOtherGuy, which loads the scripts
- [Second Sidebar for Firefox](https://github.com/aminought/firefox-second-sidebar) by aminought

GlassFox is not made or endorsed by Mozilla.

## License

[MIT](LICENSE). Notices for reused code are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
