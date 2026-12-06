from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

ProfileScope = Literal['profiles:create', 'profiles:update', 'profiles:archive', 'profiles:restore']


class ChallengeCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    scopes: list[ProfileScope] = Field(min_length=1, max_length=4)

    @field_validator('scopes')
    @classmethod
    def unique(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError('Escopos repetidos')
        return sorted(value)


class ChallengeOut(BaseModel):
    id: UUID
    scopes: list[ProfileScope]
    expires_at: datetime


class ChallengeVerify(BaseModel):
    # SecretStr: validation errors never echo the password back.
    model_config = ConfigDict(extra='forbid', hide_input_in_errors=True)
    password: SecretStr = Field(min_length=1, max_length=1024)


class GrantOut(BaseModel):
    scopes: list[ProfileScope]
    expires_at: datetime
