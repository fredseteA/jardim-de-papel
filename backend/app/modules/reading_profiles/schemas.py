from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.modules.accounts.schemas import AccountName
from app.modules.reading_profiles.catalog import AvatarKey, DEFAULT_AVATAR

ProfileType = Literal['adult', 'child']
ProfileStatus = Literal['active', 'archived', 'all']


class ReadingPreferences(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    version: Literal[1] = 1
    font_size: int = Field(default=18, ge=14, le=28)
    line_height: float = Field(default=1.65, ge=1.3, le=2.2, allow_inf_nan=False)
    theme: Literal['light', 'sepia', 'dark'] = 'light'
    alignment: Literal['left', 'justify'] = 'left'
    contrast: Literal['auto', 'dark', 'light'] = 'auto'
    reduce_motion: bool = False

    @field_validator('version', mode='before')
    @classmethod
    def version_is_integer(cls, value):
        if type(value) is not int or value != 1:
            raise ValueError('Versão de preferências inválida.')
        return value


class ProfileCreate(AccountName):
    profile_type: ProfileType = 'child'
    avatar_key: AvatarKey = DEFAULT_AVATAR
    preferences: ReadingPreferences = Field(default_factory=ReadingPreferences)


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    display_name: str | None = Field(default=None, min_length=2, max_length=80)
    avatar_key: AvatarKey | None = None
    preferences: ReadingPreferences | None = None

    @field_validator('display_name', mode='before')
    @classmethod
    def normalize_name(cls, value):
        return AccountName.model_validate({'display_name': value}).display_name

    @model_validator(mode='after')
    def require_changes(self):
        if not self.model_fields_set or any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError('Informe ao menos um campo válido; valores nulos não são permitidos.')
        return self


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra='forbid')
    id: UUID
    display_name: str
    profile_type: ProfileType
    avatar_key: AvatarKey
    preferences: ReadingPreferences
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime


class AvatarOut(BaseModel):
    key: AvatarKey
    label: str
