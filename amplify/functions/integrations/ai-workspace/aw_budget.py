"""AI spend control. Prices are configuration (SystemConfig), never hard-coded guesses.

A model with no configured price cannot run, because an unpriced call cannot be limited. Costs are
integers in micro-USD to avoid float drift. The ledger is the existing AIInteractions table.
"""
from typing import Dict, Optional

MICRO = 1_000_000


class BudgetError(Exception):
    pass


def estimate_micro_usd(prices: Dict[str, Dict[str, int]], model: str, input_tokens: int, output_tokens: int) -> int:
    """prices[model] = {"inPerMTok": micro-USD per 1M input tokens, "outPerMTok": ...}."""
    p = prices.get(model)
    if not p or "inPerMTok" not in p or "outPerMTok" not in p:
        raise BudgetError("no price configured for model; refusing to run an unpriced call")
    if input_tokens < 0 or output_tokens < 0:
        raise BudgetError("negative token count")
    return (input_tokens * p["inPerMTok"] + output_tokens * p["outPerMTok"] + MICRO - 1) // MICRO


def check_budget(spent_micro: int, estimate_micro: int, limit_micro: Optional[int], label: str = "daily") -> None:
    if limit_micro is None:
        raise BudgetError("no %s AI spending limit configured; set one before enabling AI calls" % label)
    if spent_micro + estimate_micro > limit_micro:
        raise BudgetError("%s AI spending limit would be exceeded" % label)
