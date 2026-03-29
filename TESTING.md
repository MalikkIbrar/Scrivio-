# Manual Testing Guide

## Start all services

```bash
pkill -9 -f "uvicorn|celery|vite" 2>/dev/null; sleep 2
nohup ~/rp_venv/bin/uvicorn backend.main:app --host 0.0.0.0 --port 8000 > /tmp/uvicorn.log 2>&1 &
nohup ~/rp_venv/bin/celery -A backend.tasks.celery_app worker --loglevel=info --concurrency=2 > /tmp/celery.log 2>&1 &
nohup npx vite --port 5173 --host > /tmp/vite.log 2>&1 &
sleep 5 && curl -s http://localhost:8000/api/v1/health
```

## Reset credits

```bash
python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
c.execute('UPDATE users SET credits_remaining = 10')
c.commit(); c.close(); print('done')
"
```

## Clear stuck papers

```bash
python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
c.execute(\"UPDATE papers SET status='failed' WHERE status IN ('queued','running')\")
c.commit(); c.close(); print('done')
"
```

## Get latest paper ID and status

```bash
python3 -c "
import sqlite3; c = sqlite3.connect('data/researchpilot.db')
rows = c.execute('SELECT id, status, word_count, created_at FROM papers ORDER BY created_at DESC LIMIT 5').fetchall()
for r in rows: print(r)
c.close()
"
```

## Check Redis events for a paper

```bash
PAPER_ID="paste-id-here"
redis-cli llen "paper:$PAPER_ID:events"
redis-cli lrange "paper:$PAPER_ID:events" 0 -1
```

## Check events endpoint

```bash
PAPER_ID="paste-id-here"
curl -s "http://localhost:8000/api/v1/papers/$PAPER_ID/events" \
  -H "Authorization: Bearer dev-token" | python3 -m json.tool
```

## Watch Celery worker live

```bash
tail -f /tmp/celery.log
```

## Watch uvicorn logs live

```bash
tail -f /tmp/uvicorn.log
```
