"""Allow running SkyDesk via `python -m skydesk`."""

from skydesk.main import main

if __name__ == "__main__":
    raise SystemExit(main())
