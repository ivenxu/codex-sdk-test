# Debugging the TUI

## Debug Logs Location

All debug logs are written to: **`debug.log`** in the project directory.

## How to View Logs

### Option 1: Tail logs in real-time (recommended)
In a separate terminal:
```bash
cd /home/iven/toys/codex-sdk-test
tail -f debug.log
```

### Option 2: View logs after running
```bash
cd /home/iven/toys/codex-sdk-test
npm start
# ... use the TUI ...
# Then view logs:
cat debug.log
```

### Option 3: Clear and watch
```bash
cd /home/iven/toys/codex-sdk-test
rm -f debug.log  # Clear old logs
npm start &
tail -f debug.log
```

## What Gets Logged

1. **All notifications from app-server:**
   - `NOTIFICATION: <method> <params>`
   
2. **Specific event handlers:**
   - `item/started` - When items begin
   - `item/agentMessage/delta` - Streaming text
   - `item/completed` - When items finish
   - `turn/completed` - When turns finish
   - `turn/failed` - When turns fail
   
3. **Server requests (approvals):**
   - `SERVER REQUEST: <full request object>`
   
4. **Errors:**
   - `ERROR: <error details>`
   - `ERROR: app-server stderr: <stderr output>`
   
5. **Guardian AI:**
   - `Guardian reviewing: <review params>`
   - `Guardian decision: <status>`

## Example Log Output

```
=== TUI Debug Log Started at 2026-06-17T06:58:00.000Z ===

[2026-06-17T06:58:01.234Z] NOTIFICATION: thread/started {...}
[2026-06-17T06:58:02.456Z] NOTIFICATION: turn/started {...}
[2026-06-17T06:58:02.789Z] item/started {
  "item": {
    "type": "agentMessage",
    "id": "msg-123"
  }
}
[2026-06-17T06:58:02.890Z] item/agentMessage/delta {
  "delta": "Hello"
}
[2026-06-17T06:58:02.991Z] item/agentMessage/delta {
  "delta": " world"
}
[2026-06-17T06:58:03.100Z] item/completed {
  "item": {
    "type": "agentMessage",
    "id": "msg-123"
  }
}
[2026-06-17T06:58:03.200Z] turn/completed {
  "usage": {
    "inputTokens": 10,
    "outputTokens": 5
  }
}
```

## Common Issues

### 1. No notifications logged
**Problem:** The `debug.log` file has the header but no NOTIFICATION entries.

**Possible causes:**
- App-server process not starting
- Connection initialization failed
- Thread not created successfully

**Check:**
- Look for ERROR entries in the log
- Check if app-server process is running: `ps aux | grep "codex app-server"`

### 2. Notifications logged but no deltas
**Problem:** You see `NOTIFICATION: ...` but no `item/agentMessage/delta`.

**Possible causes:**
- Event name mismatch (e.g., app-server uses different event names)
- Delta structure different than expected
- Messages not streaming (delivered all at once)

**Solution:**
- Check the NOTIFICATION entries to see actual event names
- Look for the full notification structure

### 3. Events received but messages not showing in UI
**Problem:** Logs show deltas, but UI doesn't update.

**Possible causes:**
- Message state not updating correctly
- Item ID mismatch
- React re-render not triggered

**Solution:**
- Check if `currentMsgRef.current` is set correctly
- Verify message array is being updated

## Tips

1. **Always run with logs in a second terminal:**
   ```bash
   # Terminal 1:
   npm start
   
   # Terminal 2:
   tail -f debug.log
   ```

2. **Clear logs between runs for clarity:**
   ```bash
   rm debug.log && npm start
   ```

3. **Search for specific events:**
   ```bash
   grep "item/agentMessage/delta" debug.log
   ```

4. **Count events:**
   ```bash
   grep -c "NOTIFICATION:" debug.log
   ```
