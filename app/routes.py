import csv
import io
import random

from flask import Blueprint, jsonify, redirect, render_template, request, url_for

from .db import get_db

bp = Blueprint("main", __name__)


def rows_to_dicts(rows):
    return [dict(row) for row in rows]


def get_home_data():
    db = get_db()
    stats = db.execute(
        """
        SELECT
            COUNT(*) AS total_words,
            COALESCE(SUM(review_count), 0) AS total_reviews,
            COALESCE(SUM(correct_count), 0) AS total_correct
        FROM words
        """
    ).fetchone()
    due_count = db.execute(
        """
        SELECT COUNT(*) AS count
        FROM words
        WHERE next_review_at IS NULL OR date(next_review_at) <= date('now')
        """
    ).fetchone()["count"]
    return stats, due_count


def get_words_data():
    db = get_db()
    words = db.execute(
        """
        SELECT *
        FROM words
        ORDER BY words.created_at DESC
        """
    ).fetchall()
    return words


def get_recent_records(limit=50):
    db = get_db()
    return db.execute(
        """
        SELECT study_records.*, words.word
        FROM study_records
        LEFT JOIN words ON study_records.word_id = words.id
        ORDER BY study_records.created_at DESC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()


def import_word_rows(rows):
    db = get_db()
    imported = 0
    skipped = 0

    for row in rows:
        if len(row) < 2:
            skipped += 1
            continue

        word = row[0].strip()
        meaning = row[1].strip()
        example = row[2].strip() if len(row) > 2 else ""
        if not word or not meaning or word == "单词":
            skipped += 1
            continue

        db.execute(
            """
            INSERT INTO words (word, meaning, example, next_review_at)
            VALUES (?, ?, ?, date('now'))
            """,
            (word, meaning, example),
        )
        imported += 1

    db.commit()
    return imported, skipped


@bp.route("/")
def index():
    stats, due_count = get_home_data()
    return render_template("index.html", stats=stats, due_count=due_count)


@bp.route("/words")
def words_page():
    words = get_words_data()
    return render_template(
        "words.html",
        words=words,
        message=request.args.get("message"),
    )


@bp.route("/words/import", methods=["POST"])
def import_words():
    uploaded_file = request.files.get("word_file")
    rows = []

    if uploaded_file and uploaded_file.filename:
        raw_text = uploaded_file.read().decode("utf-8-sig")
        rows = list(csv.reader(io.StringIO(raw_text)))

    if rows:
        imported, skipped = import_word_rows(rows)
        message = f"导入完成：新增 {imported} 个单词，跳过 {skipped} 行。"
    else:
        message = "没有读取到内容，请选择 CSV 或 TXT 文件。"

    return redirect(url_for("main.words_page", message=message))


@bp.route("/review")
def review_page():
    stats, due_count = get_home_data()
    recent_records = get_recent_records()
    return render_template(
        "review.html",
        stats=stats,
        due_count=due_count,
        recent_records=recent_records,
    )


@bp.route("/test")
def test_page():
    return render_template("test.html")


@bp.route("/words", methods=["POST"])
def add_word():
    word = request.form.get("word", "").strip()
    meaning = request.form.get("meaning", "").strip()
    example = request.form.get("example", "").strip()

    if word and meaning:
        db = get_db()
        db.execute(
            """
            INSERT INTO words (word, meaning, example, next_review_at)
            VALUES (?, ?, ?, date('now'))
            """,
            (word, meaning, example),
        )
        db.commit()
    return redirect(url_for("main.words_page"))


@bp.route("/words/<int:word_id>/edit", methods=["POST"])
def edit_word(word_id):
    db = get_db()
    db.execute(
        """
        UPDATE words
        SET word = ?, meaning = ?, example = ?
        WHERE id = ?
        """,
        (
            request.form.get("word", "").strip(),
            request.form.get("meaning", "").strip(),
            request.form.get("example", "").strip(),
            word_id,
        ),
    )
    db.commit()
    return redirect(url_for("main.words_page"))


@bp.route("/words/<int:word_id>/delete", methods=["POST"])
def delete_word(word_id):
    db = get_db()
    db.execute("DELETE FROM words WHERE id = ?", (word_id,))
    db.commit()
    return redirect(url_for("main.words_page"))


@bp.route("/api/words")
def api_words():
    mode = request.args.get("mode", "all")
    db = get_db()
    query = "SELECT * FROM words"
    if mode == "due":
        rows = db.execute(
            query
            + " WHERE next_review_at IS NULL OR date(next_review_at) <= date('now') ORDER BY RANDOM()"
        ).fetchall()
    else:
        rows = db.execute(query + " ORDER BY RANDOM()").fetchall()
    return jsonify(rows_to_dicts(rows))


@bp.route("/api/record", methods=["POST"])
def api_record():
    data = request.get_json() or {}
    word_id = data.get("word_id")
    mode = data.get("mode", "review")
    result = data.get("result", "seen")
    db = get_db()

    if word_id:
        is_correct = result == "correct"
        next_days = 3 if is_correct else 1
        db.execute(
            """
            UPDATE words
            SET review_count = review_count + 1,
                correct_count = correct_count + ?,
                last_reviewed_at = datetime('now'),
                next_review_at = date('now', ?)
            WHERE id = ?
            """,
            (1 if is_correct else 0, f"+{next_days} days", word_id),
        )
        db.execute(
            "INSERT INTO study_records (word_id, mode, result) VALUES (?, ?, ?)",
            (word_id, mode, result),
        )
        db.commit()
    return jsonify({"ok": True})


@bp.route("/api/test")
def api_test():
    test_type = request.args.get("type", "en_to_cn")
    db = get_db()
    rows = db.execute("SELECT * FROM words ORDER BY RANDOM() LIMIT 10").fetchall()
    words = rows_to_dicts(rows)
    all_rows = rows_to_dicts(db.execute("SELECT * FROM words").fetchall())
    meanings = [word["meaning"] for word in words]
    word_texts = [word["word"] for word in all_rows]

    questions = []
    for word in words:
        question = {**word, "test_type": test_type}
        if test_type == "cn_to_en":
            wrong_options = [text for text in word_texts if text != word["word"]]
            options = random.sample(wrong_options, min(3, len(wrong_options)))
            options.append(word["word"])
            random.shuffle(options)
            question["prompt"] = word["meaning"]
            question["answer"] = word["word"]
            question["options"] = options
        elif test_type == "spelling":
            question["prompt"] = word["meaning"]
            question["answer"] = word["word"]
            question["options"] = []
        else:
            wrong_options = [meaning for meaning in meanings if meaning != word["meaning"]]
            options = random.sample(wrong_options, min(3, len(wrong_options)))
            options.append(word["meaning"])
            random.shuffle(options)
            question["prompt"] = word["word"]
            question["answer"] = word["meaning"]
            question["options"] = options
        questions.append(question)

    return jsonify(questions)
