import unicodedata
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator


class AccountName(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    display_name: str = Field(min_length=2, max_length=80)

    @field_validator('display_name', mode='before')
    @classmethod
    def normalize_name(cls, value):
        if not isinstance(value, str):
            raise ValueError('Informe o nome do responsável.')
        if any(unicodedata.category(char).startswith('C') for char in value):
            raise ValueError('O nome não pode conter caracteres de controle.')
        return ' '.join(value.split())


class BootstrapAccount(AccountName):
    pass


class UpdateAccount(AccountName):
    pass


class AccountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    display_name: str | None
    role: Literal['reader', 'admin']
