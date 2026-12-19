import os
from sqlalchemy import create_engine
from alembic import context
with create_engine(os.environ['DATABASE_URL'].replace('postgresql://','postgresql+psycopg://')).connect() as conn:
    context.configure(connection=conn)
    with context.begin_transaction():
        context.run_migrations()
