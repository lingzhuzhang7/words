let reviewWords = [];
let reviewIndex = 0;
let testQuestions = [];
let testIndex = 0;
let testCorrectCount = 0;

function speak(text) {
  if (!("speechSynthesis" in window)) {
    alert("当前浏览器不支持发音功能。");
    return;
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

async function record(wordId, mode, result) {
  await fetch("/api/record", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ word_id: wordId, mode, result }),
  });
}

function renderReviewCard() {
  const card = document.querySelector("#reviewCard");
  if (!card) {
    return;
  }

  if (!reviewWords.length) {
    card.innerHTML = `<p class="muted">今天没有待复习单词，或者你的词库还是空的。</p>`;
    return;
  }

  const item = reviewWords[reviewIndex];
  card.innerHTML = `
    <p class="muted">${reviewIndex + 1} / ${reviewWords.length}</p>
    <h3 class="big-word">${item.word}</h3>
    <button type="button" data-speak="${item.word}">发音</button>
    <p class="answer" id="reviewAnswer">${item.meaning}</p>
    ${item.example ? `<p class="muted">${item.example}</p>` : ""}
    <div class="actions">
      <button type="button" id="showAnswer">显示答案</button>
      <button type="button" id="forgotBtn">没记住</button>
      <button type="button" id="knownBtn">记住了</button>
    </div>
  `;

  document.querySelector("#showAnswer").addEventListener("click", () => {
    document.querySelector("#reviewAnswer").classList.add("show");
  });
  document.querySelector("#forgotBtn").addEventListener("click", async () => {
    await record(item.id, "review", "wrong");
    nextReview();
  });
  document.querySelector("#knownBtn").addEventListener("click", async () => {
    await record(item.id, "review", "correct");
    nextReview();
  });
}

function nextReview() {
  reviewIndex += 1;
  const card = document.querySelector("#reviewCard");

  if (reviewIndex >= reviewWords.length) {
    card.innerHTML = `
      <h3>今日复习完成</h3>
      <p class="muted">刷新页面后，统计和学习记录会更新。</p>
    `;
    return;
  }

  renderReviewCard();
}

function renderTestCard() {
  const card = document.querySelector("#testCard");
  if (!card) {
    return;
  }

  if (!testQuestions.length) {
    card.innerHTML = `<p class="muted">至少添加 2 个单词后，选择题会更有用；拼写模式添加 1 个单词也可以开始。</p>`;
    return;
  }

  const item = testQuestions[testIndex];
  const modeName = {
    en_to_cn: "英文选意",
    cn_to_en: "中文选词",
    spelling: "单词拼写",
  }[item.test_type];

  if (item.test_type === "spelling") {
    card.innerHTML = `
      <p class="muted">${testIndex + 1} / ${testQuestions.length} · ${modeName}</p>
      <h3 class="big-word">${item.prompt}</h3>
      ${item.example ? `<p class="muted">${item.example}</p>` : ""}
      <div class="spelling-form">
        <input id="spellingAnswer" autocomplete="off" placeholder="输入英文单词">
        <button type="button" id="submitSpelling">提交</button>
      </div>
      <p class="feedback" id="testFeedback"></p>
    `;

    document.querySelector("#submitSpelling").addEventListener("click", () => {
      submitSpellingAnswer(item);
    });
    document.querySelector("#spellingAnswer").addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        submitSpellingAnswer(item);
      }
    });
    return;
  }

  card.innerHTML = `
    <p class="muted">${testIndex + 1} / ${testQuestions.length} · ${modeName}</p>
    <h3 class="big-word">${item.prompt}</h3>
    ${item.test_type === "en_to_cn" ? `<button type="button" data-speak="${item.word}">发音</button>` : ""}
    <div class="options">
      ${item.options.map((option) => `<button type="button" class="option">${option}</button>`).join("")}
    </div>
    <p class="feedback" id="testFeedback"></p>
  `;

  document.querySelectorAll(".option").forEach((button) => {
    button.addEventListener("click", async () => {
      const isCorrect = button.textContent === item.answer;
      button.classList.add(isCorrect ? "correct" : "wrong");
      document.querySelectorAll(".option").forEach((optionButton) => {
        optionButton.disabled = true;
        if (optionButton.textContent === item.answer) {
          optionButton.classList.add("correct");
        }
      });
      document.querySelector("#testFeedback").textContent = isCorrect
        ? "答对了"
        : `答错了，正确答案是：${item.answer}`;
      if (isCorrect) {
        testCorrectCount += 1;
      }
      await record(item.id, "test", isCorrect ? "correct" : "wrong");

      setTimeout(() => {
        nextTestQuestion();
      }, 900);
    });
  });
}

async function submitSpellingAnswer(item) {
  const input = document.querySelector("#spellingAnswer");
  const button = document.querySelector("#submitSpelling");
  const feedback = document.querySelector("#testFeedback");
  const userAnswer = input.value.trim().toLowerCase();
  const correctAnswer = item.answer.trim().toLowerCase();
  const isCorrect = userAnswer === correctAnswer;

  input.disabled = true;
  button.disabled = true;
  input.classList.add(isCorrect ? "correct" : "wrong");
  feedback.textContent = isCorrect ? "拼写正确" : `拼写错误，正确答案是：${item.answer}`;
  if (isCorrect) {
    testCorrectCount += 1;
  }
  await record(item.id, "test", isCorrect ? "correct" : "wrong");

  setTimeout(() => {
    nextTestQuestion();
  }, 1100);
}

function nextTestQuestion() {
  const card = document.querySelector("#testCard");
  testIndex += 1;
  if (testIndex >= testQuestions.length) {
    card.innerHTML = `
      <h3>测试完成</h3>
      <p class="muted">本次答对 ${testCorrectCount} / ${testQuestions.length} 题。刷新学习页面后可以看到新的学习记录。</p>
    `;
  } else {
    renderTestCard();
  }
}

document.addEventListener("click", (event) => {
  const speakText = event.target.dataset.speak || event.target.dataset.word;
  if (speakText) {
    speak(speakText);
  }
});

const startReviewButton = document.querySelector("#startReview");
if (startReviewButton) {
  startReviewButton.addEventListener("click", async () => {
    const response = await fetch("/api/words?mode=due");
    reviewWords = await response.json();
    reviewIndex = 0;
    renderReviewCard();
  });
}

const startTestButton = document.querySelector("#startTest");
if (startTestButton) {
  startTestButton.addEventListener("click", async () => {
    const selectedType = document.querySelector('input[name="testType"]:checked').value;
    const response = await fetch(`/api/test?type=${selectedType}`);
    testQuestions = await response.json();
    testIndex = 0;
    testCorrectCount = 0;
    renderTestCard();
  });
}
