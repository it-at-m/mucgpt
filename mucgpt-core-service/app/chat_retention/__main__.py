"""Run the chat retention job as a module or application directory."""

import sys
from importlib import import_module
from pathlib import Path

# In the source tree, application modules live below ``app``. The service image
# copies that directory's contents to its working directory instead.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

main = import_module("chat_retention.cli").main

if __name__ == "__main__":
    raise SystemExit(main())
