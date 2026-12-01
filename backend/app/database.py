from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings


class Base(DeclarativeBase):
    pass


connect_args = {"check_same_thread": False} if settings.is_sqlite else {}
engine = create_engine(settings.database_url, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _column_literal(column) -> str | None:
    """Best-effort literal default for a newly added non-nullable column."""
    name = column.type.__class__.__name__.lower()
    if "bool" in name:
        return "0"
    if any(token in name for token in ("integer", "float", "numeric", "decimal")):
        return "0"
    if "json" in name:
        return "'{}'"
    return "''"


def _migrate_additive_columns() -> None:
    """Add columns that exist on the models but not yet in the database.

    This is a development-friendly additive migration. It never drops or renames
    columns, so it is safe to run on every startup and works for SQLite and
    PostgreSQL alike. Destructive schema changes still require a real migration.
    """
    from sqlalchemy.dialects import postgresql, sqlite

    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    dialect = sqlite.dialect() if settings.is_sqlite else postgresql.dialect()

    with engine.begin() as connection:
        added: list[tuple[str, str]] = []
        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue
            present = {column["name"] for column in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in present:
                    continue
                col_type = column.type.compile(dialect=dialect)
                clause = f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {col_type}'
                if not column.nullable and column.server_default is None:
                    literal = _column_literal(column)
                    if literal is not None:
                        clause += f" NOT NULL DEFAULT {literal}"
                connection.execute(text(clause))
                added.append((table.name, column.name))

        # Backfill the audit chain sequence in original insertion order so the
        # hash chain stays verifiable after the additive migration.
        if ("audit_logs", "seq") in added:
            connection.execute(
                text(
                    'UPDATE audit_logs SET seq = ('
                    ' SELECT numbered.rn FROM ('
                    '  SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS rn'
                    '  FROM audit_logs'
                    " ) AS numbered WHERE numbered.id = audit_logs.id)"
                )
            )


def init_db() -> None:
    from . import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _migrate_additive_columns()
