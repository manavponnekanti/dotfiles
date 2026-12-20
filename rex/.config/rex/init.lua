-- Rex config, migrated from iTerm2 (Default profile Keyboard Map)

-- cmd+k clears the terminal (user's choice); the session picker moves to shift+cmd+k.
rex.bind("cmd+k", "com.superlogical.terminal.clear")
rex.bind("shift+cmd+k", "session.switch")

-- iTerm2 0xf728-0x0 (forward delete, hex 0x4): send ctrl+d
rex.bind("delete", "pane.send_key", { key = "ctrl+d" })
-- iTerm2 0x7f-0x80000 (alt+backspace, hex 0x1b 0x7f): send esc DEL
rex.bind("alt+backspace", "pane.send_key", { key = "alt+backspace" })
