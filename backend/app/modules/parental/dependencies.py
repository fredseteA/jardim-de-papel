"""Trusted server wiring. Tests override these with app.dependency_overrides."""
from app.modules.parental.authority import SessionAuthority, SupabaseSessionAuthority
from app.modules.parental.prover import PasswordProver, SupabasePasswordProver

_authority = SupabaseSessionAuthority()
_prover = SupabasePasswordProver()


def get_session_authority() -> SessionAuthority:
    return _authority


def get_password_prover() -> PasswordProver:
    return _prover
