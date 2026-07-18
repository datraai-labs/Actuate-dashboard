"""
RQ job queue setup.
Run the worker with: python -m worker.queue
"""
import os

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
QUEUE_NAME = "actuate_pipeline"


def get_queue():
    from redis import Redis
    from rq import Queue
    conn = Redis.from_url(REDIS_URL)
    return Queue(QUEUE_NAME, connection=conn)


def enqueue_pipeline_job(session_id: str):
    """Enqueue a pipeline run job for the given session ID."""
    from worker.pipeline_runner import run_pipeline_job
    q = get_queue()
    job = q.enqueue(
        run_pipeline_job,
        session_id,
        job_timeout=7200,  # 2 hours max
        job_id=f"pipeline_{session_id}",
    )
    return job


if __name__ == "__main__":
    """Run as: python -m worker.queue"""
    from redis import Redis
    from rq import Worker
    conn = Redis.from_url(REDIS_URL)
    worker = Worker([QUEUE_NAME], connection=conn)
    print(f"[worker] Listening on queue '{QUEUE_NAME}' at {REDIS_URL}")
    worker.work()
