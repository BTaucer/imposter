from typing import Any

import pytest
from django.db import IntegrityError, connection
from django.db.migrations.executor import MigrationExecutor


@pytest.mark.django_db(transaction=True)
def test_migrations_turn_the_old_levels_into_required_roles_and_back() -> None:
    def migrate(target: str | None) -> Any:
        executor = MigrationExecutor(connection)
        targets = [("categories", target)] if target else executor.loader.graph.leaf_nodes()
        executor.migrate(targets)
        state = MigrationExecutor(connection).loader.project_state(targets)
        return state.apps.get_model("categories", "Category")

    try:
        old = migrate("0002_seed_categories")
        old.objects.all().delete()
        for level in ["free", "limited", "premium"]:
            old.objects.create(name=level, tier=level, daily_limit=7)

        new = migrate("0004_category_required_role_data")
        rows = new.objects.values_list("name", "required_role", "daily_limit")
        assert sorted(rows) == [("free", "free", None), ("limited", "basic", 7), ("premium", "premium", None)]
        new.objects.create(name="staff", required_role="admin")
        new.objects.create(name="open", required_role="basic")

        old = migrate("0002_seed_categories")
        assert sorted(old.objects.values_list("name", "tier", "daily_limit")) == [
            ("free", "free", 3),
            ("limited", "limited", 7),
            ("open", "limited", 3),
            ("premium", "premium", 3),
            ("staff", "premium", 3),
        ]
    finally:
        migrate(None)


@pytest.mark.django_db(transaction=True)
def test_migrations_turn_free_categories_into_basic_ones_without_a_limit() -> None:
    def migrate(target: str | None) -> Any:
        executor = MigrationExecutor(connection)
        targets = [("categories", target)] if target else executor.loader.graph.leaf_nodes()
        executor.migrate(targets)
        state = MigrationExecutor(connection).loader.project_state(targets)
        return state.apps.get_model("categories", "Category")

    try:
        old = migrate("0004_category_required_role_data")
        old.objects.all().delete()
        for role in ["free", "basic", "premium", "admin"]:
            old.objects.create(name=role, required_role=role, daily_limit=7)

        expected = [("admin", "admin", 7), ("basic", "basic", 7), ("free", "basic", None), ("premium", "premium", 7)]
        new = migrate("0005_remove_free_required_role")
        assert sorted(new.objects.values_list("name", "required_role", "daily_limit")) == expected
        with pytest.raises(IntegrityError):
            new.objects.filter(name="basic").update(required_role="free")

        old = migrate("0004_category_required_role_data")
        assert sorted(old.objects.values_list("name", "required_role", "daily_limit")) == expected
    finally:
        migrate(None)


def _migrate(target: str | None) -> Any:
    """Migrates the app, to the newest when `target` is None, and returns the models of that point."""
    executor = MigrationExecutor(connection)
    targets = [("categories", target)] if target else executor.loader.graph.leaf_nodes()
    executor.migrate(targets)
    return MigrationExecutor(connection).loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_migrations_move_the_hints_into_their_table_and_back() -> None:
    try:
        apps = _migrate("0005_remove_free_required_role")
        Category = apps.get_model("categories", "Category")
        Word = apps.get_model("categories", "Word")
        Category.objects.all().delete()
        seeded = Category.objects.create(name="Općenito")
        own = Category.objects.create(name="Moje")
        Word.objects.create(category=seeded, text="Pizza", hint="Dostava")  # also a seeded extra
        Word.objects.create(category=seeded, text="Kava", hint="")
        Word.objects.create(category=seeded, text="Staffova riječ", hint="njihov trag")
        Word.objects.create(category=own, text="Burek", hint="moj")

        apps = _migrate("0008_remove_word_hint")
        Hint = apps.get_model("categories", "Hint")
        rows = Hint.objects.values_list("word__text", "text", "status")
        assert sorted(rows) == [
            ("Burek", "moj", "initial"),
            ("Pizza", "Dostava", "initial"),
            ("Staffova riječ", "njihov trag", "initial"),
        ]

        apps = _migrate("0009_seed_hints")
        Hint = apps.get_model("categories", "Hint")

        def hints_of(word: str) -> list[str]:
            return list(Hint.objects.filter(word__text=word).order_by("created_at", "pk").values_list("text", flat=True))

        # "dostava" is there already in another case; the other seeded words no longer exist.
        assert hints_of("Pizza") == ["Dostava", "kutija", "trokut", "peć"]
        assert len(hints_of("Kava")) == 4
        assert hints_of("Staffova riječ") == ["njihov trag"]
        assert hints_of("Burek") == ["moj"]  # another category

        # Back: the oldest initial hint, so a suggested one is passed over.
        Hint.objects.filter(word__text="Pizza", text="Dostava").update(status="suggested")
        Hint.objects.filter(word__text="Burek").update(status="suggested")
        apps = _migrate("0005_remove_free_required_role")
        words = apps.get_model("categories", "Word").objects
        assert dict(words.values_list("text", "hint")) == {
            "Pizza": "kutija",
            "Kava": "pauza",
            "Staffova riječ": "njihov trag",
            "Burek": "",
        }
    finally:
        _migrate(None)
