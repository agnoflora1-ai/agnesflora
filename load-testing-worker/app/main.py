import argparse

from app.worker.job_consumer import run_job_once, run_worker


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--job-id")
    args = parser.parse_args()
    if args.job_id:
        run_job_once(args.job_id)
    else:
        run_worker()
