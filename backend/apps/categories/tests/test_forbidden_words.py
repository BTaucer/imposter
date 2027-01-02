import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError

from apps.categories.models import Category, ForbiddenWord, Word
from apps.categories.services import forbidden_word_create, forbidden_word_update, forbidden_word_use
from apps.categories.tests.helpers import add_forbidden, make_word
from apps.games.tests.helpers import make_user
from apps.users.models import User

pytestmark = pytest.mark.django_db


@pytest.fixture
def category() -> Category:
    Category.objects.all().delete()  # the seeded one; rolled back after the test
    return Category.objects.create(name="Test")


@pytest.fixture
def admin_user() -> User:
    return make_user(staff=True)


def texts(word: Word) -> list[tuple[str, str]]:
    return list(word.forbidden_words.order_by("pk").values_list("text", "status"))


def test_forbidden_word_is_unique_per_word_whatever_the_case(category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", forbidden=("Peć",))
    make_word(category, "Pizza", forbidden=("peć",))  # another word may have it
    make_word(category, "Tost", hints=("peć",), forbidden=("peć",))  # and so may a hint
    with pytest.raises(ValidationError, match="već ima tu zabranjenu riječ"):
        forbidden_word_create(user=admin_user, word=word, text="PEĆ", status=ForbiddenWord.Status.SUGGESTED)
    other = forbidden_word_create(user=admin_user, word=word, text="brašno", status=ForbiddenWord.Status.INITIAL)
    with pytest.raises(ValidationError):
        forbidden_word_update(user=admin_user, forbidden_word_id=other.pk, data={"text": "peć"})
    with pytest.raises(IntegrityError):
        ForbiddenWord.objects.create(word=word, text="peć")


def test_status_is_constrained(category: Category) -> None:
    make_word(category, "Kruh", forbidden=("a",))
    with pytest.raises(IntegrityError):
        ForbiddenWord.objects.update(status="nope")


def test_forbidden_word_use_counts_only_what_changes(category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", forbidden=("a",))
    [new] = add_forbidden(word, "b", status=ForbiddenWord.Status.SUGGESTED)
    ids = list(word.forbidden_words.values_list("pk", flat=True))
    assert forbidden_word_use(user=admin_user, forbidden_word_ids=ids) == 1
    new.refresh_from_db()
    assert new.status == ForbiddenWord.Status.INITIAL
    assert new.updated_at > new.created_at
