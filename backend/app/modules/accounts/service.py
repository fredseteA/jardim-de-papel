from uuid import UUID, uuid4
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from app.models import User
from app.modules.accounts.schemas import AccountOut


def database_unavailable(error: SQLAlchemyError) -> HTTPException:
    # Never expose SQL, connection details or driver messages to the client.
    missing_column = getattr(getattr(error, 'orig', None), 'sqlstate', None) == '42703'
    return HTTPException(503, detail={
        'code': 'account_schema_not_ready' if missing_column else 'account_service_unavailable',
        'message': 'A preparação da conta está temporariamente indisponível. Tente novamente mais tarde.',
    })


def account_statement(subject: str, display_name: str):
    # Unique subject arbitrates concurrent first logins. Never update an
    # existing account's name/role, especially an administrator.
    return insert(User).values(id=uuid4(), auth_provider_subject=str(UUID(subject)), display_name=display_name, role='reader').on_conflict_do_nothing(index_elements=[User.auth_provider_subject])


def get_account(session: Session, subject: str) -> User:
    try:
        account = session.scalar(select(User).where(User.auth_provider_subject == str(UUID(subject))))
    except SQLAlchemyError as error:
        session.rollback()
        raise database_unavailable(error) from None
    if account is None:
        raise HTTPException(404, detail={'code': 'account_not_provisioned', 'message': 'Sua identidade está autenticada, mas a conta ainda não foi provisionada.'})
    return account


def bootstrap_account(session: Session, subject: str, display_name: str) -> AccountOut:
    try:
        session.execute(account_statement(subject, display_name))
        result = AccountOut.model_validate(get_account(session, subject))
        session.commit()
        return result
    except SQLAlchemyError as error:
        session.rollback()
        raise database_unavailable(error) from None


def update_account(session: Session, subject: str, display_name: str) -> AccountOut:
    account = get_account(session, subject)
    try:
        account.display_name = display_name
        session.flush()
        result = AccountOut.model_validate(account)
        session.commit()
        return result
    except SQLAlchemyError as error:
        session.rollback()
        raise database_unavailable(error) from None
