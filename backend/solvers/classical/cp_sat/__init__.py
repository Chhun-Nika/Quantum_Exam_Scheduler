"""CP-SAT solver entry points for exam scheduling."""

from .solver import FeasibilityResult, solve_cp_sat, solve_cp_sat_feasibility

__all__ = ["FeasibilityResult", "solve_cp_sat", "solve_cp_sat_feasibility"]
