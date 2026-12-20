# Dotfiles

Config for my Mac, managed with [GNU Stow](https://www.gnu.org/software/stow/):
each top-level folder is a package that mirrors the home directory, and
`stow <package>` symlinks its files into place.

| Package | What it holds |
|---|---|
| `zsh` | `.zshrc` (Oh My Zsh, zoxide, fzf, plugins) and `.zprofile` (PATH) |
| `git` | `.gitconfig` and the global ignore file |
| `hammerspoon` | Hammerspoon 2 config: the caps-lock hyper layer (see below) |
| `rex` | Rex terminal key bindings |
| `zed` | Zed settings |
| `keyboard` | Caps Lock → F19 remap. **Not stowed**: installed as a LaunchDaemon |
| `Brewfile` | Every Homebrew formula, app and VS Code extension |

## Setting up a new Mac

### 1. Homebrew

This also installs Apple's command-line tools, which include `git`.

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
eval "$(/opt/homebrew/bin/brew shellenv)"
```

### 2. Clone this repo and install everything

```sh
git clone https://github.com/manavponnekanti/dotfiles.git ~/dotfiles
brew bundle --file=~/dotfiles/Brewfile
brew autoupdate start 86400 --upgrade --cleanup
```

The last line upgrades formulae and apps daily in the background.

### 3. Link the dotfiles

```sh
cd ~/dotfiles
stow zsh git hammerspoon rex zed
```

If stow reports a conflict, a file already exists where it wants a link (a new
Mac often has a default `~/.zshrc` or `~/.zprofile`). Delete or move it, then
run `stow` again.

### 4. Oh My Zsh

`--keep-zshrc` stops the installer replacing the stowed `.zshrc`.

```sh
sh -c "$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)" "" --unattended --keep-zshrc
```

Open a new terminal window afterwards.

### 5. Keyboard remap (Caps Lock and Right ⌘ → F19)

`hidutil` remaps the keys at the hardware level, so no app has to be running
for it. A LaunchDaemon re-applies the remap at every boot, before login. It
also swaps the ISO `§` and `` ` `` keys, putting `` ` `` back next to 1.

```sh
cd ~/dotfiles/keyboard
sudo install -o root -g wheel -m 644 local.keyremap.plist /Library/LaunchDaemons/
sudo launchctl bootstrap system /Library/LaunchDaemons/local.keyremap.plist
```

Check it worked: `hidutil property --get UserKeyMapping` should list 4 mappings.

This file is copied rather than stowed because launchd only runs a daemon from
a root-owned file. After editing it, copy it again and reload it:

```sh
sudo launchctl bootout system/local.keyremap
# then the two install commands above
```

### 6. Hammerspoon 2

Hammerspoon 2 (installed by the Brewfile) runs the hyper layer: hold Caps Lock
and press a key. Hold Caps Lock + Tab to see every binding.

1. Open **Hammerspoon 2** and go through onboarding. Keep the default config
   file, `~/.config/Hammerspoon2/init.js`: that's where stow links it.
2. Grant **Accessibility** when asked (System Settings → Privacy & Security →
   Accessibility). Window tiling, app switching and notification clearing need it.
3. Grant **Bluetooth** the first time you press Caps + ⌘B (connect AirPods).
4. Turn on **Launch at login** in Hammerspoon's settings.

Some bindings hand off to other apps, which need setting up separately:

- **Flowmodoro** (Caps + 2) runs the Shortcut called "Flowmodoro". Shortcuts
  sync through iCloud, so it appears once you're signed in.
- **Alfred** (Caps + ⌘N, ⌘D, ⌘Y) calls External Triggers in two Alfred
  workflows: Bear Search (`local.alfred-bear-fts`, trigger `search`) and Misc
  Shortcuts (`net.ponnekanti.misc`, triggers `downloads` and `y4`).
- **Shottr** (Caps + 4, 5) needs Shottr running.
- **Google search** (Caps + ⌘ + click on selected text) runs Safari's "Search
  With Google" Service. Give it the shortcut ⌃⌥⇧⌘G in System Settings →
  Keyboard → Keyboard Shortcuts → Services → Searching → Search With Google.

App keys (Caps + a letter or digit) are stored in
`hammerspoon/.config/Hammerspoon2/apps.json`. Caps + `` ` `` assigns the
frontmost app to the next key you press, and saves it there.

## Maintenance

### Editing dotfiles

Edit the files in `~/dotfiles`. They're symlinked into place, so changes take
effect straight away. Reload Hammerspoon with Caps + ⌘R.

After a Hammerspoon 2 update, check the config still matches its API:

```sh
npx -y -p typescript tsc -p ~/.config/Hammerspoon2/jsconfig.json
```

No output means no problems.

### Homebrew

Install something new, then add it to the `Brewfile` by hand, in the right
group. To see what's installed but missing from the `Brewfile`:

```sh
brew bundle cleanup --file=~/dotfiles/Brewfile
```

That only lists; add `--force` to uninstall them instead.

### Adding a dotfile package

To manage `~/.config/foo/config.toml`, for example:

```sh
mkdir -p ~/dotfiles/foo/.config/foo
mv ~/.config/foo/config.toml ~/dotfiles/foo/.config/foo/
cd ~/dotfiles && stow foo
```

Then add `foo` to the `stow` command and the table at the top of this file.

### Removing a package

```sh
cd ~/dotfiles && stow -D <package>
```
