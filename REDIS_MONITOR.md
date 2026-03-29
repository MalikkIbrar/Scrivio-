# Redis Worker Monitor — Live Event Viewer

Use these commands to watch the pipeline working in real time.

---

## Watch a specific paper's events live

```bash
# Step 1: Get the latest paper ID
PAPER_ID=$(python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
r = c.execute('SELECT id FROM papers ORDER BY created_at DESC LIMIT 1').fetchone()
print(r[0]); c.close()
")
echo "Watching paper: $PAPER_ID"

# Step 2: Watch events as they arrive (polls every 2 seconds)
while true; do
  clear
  echo "=== Paper: $PAPER_ID ==="
  echo "=== $(date) ==="
  echo ""
  redis-cli lrange "paper:$PAPER_ID:events" 0 -1 | python3 -c "
import sys, json
lines = [l for l in sys.stdin.read().strip().split('\n') if l]
print(f'Total events: {len(lines)}')
print()
for l in lines:
    try:
        d = json.loads(l)
        agent = d['data']['agent']
        progress = d['data']['progress']
        msg = d['data']['message']
        event = d['event']
        bar = '█' * (progress // 5) + '░' * (20 - progress // 5)
        print(f'  [{event:12}] {agent:15} {bar} {progress:3}%  {msg}')
    except: pass
"
  sleep 2
done
```

---

## One-shot: show all events for latest paper

```bash
PAPER_ID=$(python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
r = c.execute('SELECT id FROM papers ORDER BY created_at DESC LIMIT 1').fetchone()
print(r[0]); c.close()
")
echo "Paper: $PAPER_ID"
redis-cli llen "paper:$PAPER_ID:events"
redis-cli lrange "paper:$PAPER_ID:events" 0 -1 | python3 -c "
import sys, json
lines = [l for l in sys.stdin.read().strip().split('\n') if l]
print(f'Total Redis events: {len(lines)}')
for l in lines:
    try:
        d = json.loads(l)
        print(f'  [{d[\"event\"]}] {d[\"data\"][\"agent\"]:15} {d[\"data\"][\"progress\"]:3}%  {d[\"data\"][\"message\"]}')
    except: pass
"
```

---

## Check the /events API endpoint (what the frontend sees)

```bash
PAPER_ID=$(python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
r = c.execute('SELECT id FROM papers ORDER BY created_at DESC LIMIT 1').fetchone()
print(r[0]); c.close()
")
curl -s "http://localhost:8000/api/v1/papers/$PAPER_ID/events" \
  -H "Authorization: Bearer dev-token" | python3 -c "
import json, sys
d = json.load(sys.stdin)
print('source:', d.get('source'))
print('events:', len(d.get('events', [])))
print()
for e in d.get('events', []):
    print(f'  [{e[\"event\"]:12}] {e[\"data\"][\"agent\"]:15} {e[\"data\"][\"progress\"]:3}%  {e[\"data\"][\"message\"]}')
"
```

---

## Watch Celery worker output live

```bash
tail -f /tmp/celery.log
```

---

## Watch all Redis keys for active papers

```bash
redis-cli keys "paper:*:events"
```

---

## Check paper status in DB

```bash
python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
rows = c.execute('SELECT id, status, word_count, created_at FROM papers ORDER BY created_at DESC LIMIT 5').fetchall()
for r in rows: print(r)
c.close()
"
```

---

## Full pipeline health check

```bash
echo "=== Backend ===" && curl -s http://localhost:8000/api/v1/health
echo ""
echo "=== Redis ===" && redis-cli ping
echo ""
echo "=== Celery ===" && ps aux | grep celery | grep -v grep | wc -l | xargs echo "workers:"
echo ""
echo "=== Active papers ===" && python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
rows = c.execute(\"SELECT id, status FROM papers WHERE status IN ('queued','running')\").fetchall()
print(rows if rows else 'none')
c.close()
"
```
