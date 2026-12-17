// Конфигурация
const GITHUB_REPO = "Nihaochingiz/computer-science-notes";
const CATEGORIES = [
  { name: "Основные заметки", path: "notes/", icon: "📘" },
  { name: "JavaScript", path: "js/", icon: "⚡" },
  { name: "Системная аналитика · справочник", path: "notes/system_analyst/", icon: "📚", idPrefix: "system-analyst-extra" },
  { name: "Системная аналитика · конспекты", path: "notes/system_analyst/notes/", icon: "📝", idPrefix: "system-analyst-notes" },
];

let allNotes = [];
let currentNote = null;
let searchIndex = [];
let activeRoute = "";
let loadVersion = 0;
let mermaidModule;

const COURSE_CATALOG = "notes/system_analyst/catalog.json";
const TEXTBOOK_PATH = "notes/system_analyst/textbook/";

// Инициализация
document.addEventListener("DOMContentLoaded", async () => {
  await loadNotesList();
  setupEventListeners();
});

// Загрузка списка заметок из всех категорий
async function loadNotesList() {
  allNotes = [];

  const discovered = await Promise.all(CATEGORIES.map(async (category) => {
    try {
      const response = await fetch(
        `https://api.github.com/repos/${GITHUB_REPO}/contents/${category.path}`,
        { cache: "no-cache" },
      );

      if (!response.ok) {
        console.warn(`Failed to load ${category.path}: ${response.status}`);
        return [];
      }

      const files = await response.json();

      return files
        .filter(
          (file) => file.type === "file" && /\.md$/i.test(file.name)
            && file.name.toLowerCase() !== "readme.md",
        )
        .map((file) => {
          const title = file.name.slice(0, -3);
          const id = category.idPrefix
            ? `${category.idPrefix}-${encodeURIComponent(file.name)}`
            : title.toLowerCase().replace(/[^а-яa-z0-9]+/g, "-").replace(/^-|-$/g, "");

          return {
            id: id,
            title: title,
            file: file.name,
            path: category.path,
            category: category.name,
            categoryIcon: category.icon,
          };
        });

    } catch (error) {
      console.error(`Error loading ${category.path}:`, error);
      return [];
    }
  }));

  try {
    const response = await fetch(COURSE_CATALOG);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    allNotes.push(...await response.json());
  } catch (error) {
    console.error("Не удалось загрузить каталог системной аналитики:", error);
  }

  const catalogPaths = new Set(allNotes.map((note) => note.path + note.file));
  allNotes.push(...discovered.flat().filter((note) => !catalogPaths.has(note.path + note.file)));

  // Сортируем сначала по категории, потом по названию
  allNotes.sort((a, b) => {
    if (a.category !== b.category) {
      return a.category.localeCompare(b.category);
    }
    return a.title.localeCompare(b.title);
  });

  console.log(`Found ${allNotes.length} notes:`, allNotes);

  renderNavigation();
  void buildSearchIndex().then(() => {
    const searchInput = document.getElementById("searchInput");
    if (document.activeElement === searchInput) showSearchResults(searchInput.value);
  });

  // Загружаем первую заметку или из URL
  if (allNotes.length > 0) {
    openLocation();
  } else {
    document.getElementById("markdownContent").innerHTML = `
            <div style="text-align: center; padding: 60px 20px;">
                <p>📁 Нет доступных заметок</p>
                <p style="font-size: 14px; color: #57606a; margin-top: 12px;">
                    Добавьте .md файлы в папки <code>notes/</code> и <code>js/</code>
                </p>
            </div>
        `;
    document.getElementById("pageTitle").textContent = "Нет заметок";
  }
}

// Построение навигации с категориями
function renderNavigation() {
  const navList = document.getElementById("navList");

  if (allNotes.length === 0) {
    navList.innerHTML =
      '<li class="nav-item"><div class="nav-item-title">Загрузка заметок...</div></li>';
    return;
  }

  // Группируем заметки по категориям
  const grouped = {};
  for (const note of allNotes) {
    if (!grouped[note.category]) {
      grouped[note.category] = [];
    }
    grouped[note.category].push(note);
  }

  let html = "";
  for (const [category, notes] of Object.entries(grouped)) {
    const icon = notes[0]?.categoryIcon || "📄";
    html += `
            <li class="nav-category">
                <div class="nav-category-header">
                    <span class="nav-category-icon">${icon}</span>
                    <span class="nav-category-title">${escapeHtml(category)}</span>
                </div>
                <ul class="nav-category-items">
        `;

    for (const note of notes) {
      html += `
                <li class="nav-item" data-id="${note.id}">
                    <div class="nav-item-title">${escapeHtml(note.title)}</div>
                </li>
            `;
    }

    html += `</ul></li>`;
  }

  navList.innerHTML = html;

  // Добавляем обработчики кликов
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => {
      const id = item.dataset.id;
      loadNote(id);
      closeSidebarOnMobile();
    });
  });
}

// Закрытие сайдбара на мобильных устройствах
function closeSidebarOnMobile() {
  if (window.innerWidth <= 768) {
    const sidebar = document.getElementById("sidebar");
    if (sidebar && sidebar.classList.contains("open")) {
      sidebar.classList.remove("open");
    }
  }
}

function readNoteRoute() {
  const [id, anchor = ""] = window.location.hash.slice(1).split("#");
  try {
    return [decodeURIComponent(id), decodeURIComponent(anchor)];
  } catch {
    return [];
  }
}

function openLocation() {
  const [id, anchor] = readNoteRoute();
  if (allNotes.some((note) => note.id === id)) {
    loadNote(id, anchor);
  } else if (allNotes.length > 0) {
    loadNote(allNotes[0].id);
  }
}

function noteRoute(id, anchor) {
  return `#${encodeURIComponent(id)}${anchor ? "#" + encodeURIComponent(anchor) : ""}`;
}

function noteFileUrl(note) {
  return new URL(note.path + encodeURIComponent(note.file), document.baseURI);
}

function bindNoteLink(link, id, anchor = "") {
  link.href = noteRoute(id, anchor);
  link.addEventListener("click", (event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    loadNote(id, anchor);
  });
}

// Загрузка заметки
async function loadNote(id, anchor = "") {
  currentNote = allNotes.find((n) => n.id === id);
  if (!currentNote) {
    console.error("Note not found:", id);
    return;
  }

  const route = noteRoute(id, anchor);
  if (route === activeRoute) {
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
    return;
  }
  activeRoute = route;
  const version = ++loadVersion;
  const note = currentNote;

  // Обновляем активный пункт в меню
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.id === id);
  });

  // Обновляем заголовок
  document.getElementById("pageTitle").textContent = currentNote.title;

  // Обновляем URL
  if (window.location.hash !== route) window.location.hash = route;

  // Показываем индикатор загрузки
  const contentDiv = document.getElementById("markdownContent");
  contentDiv.classList.toggle("course-note", note.path.startsWith("notes/system_analyst/"));
  contentDiv.innerHTML =
    '<div style="text-align: center; padding: 60px;">📖 Загрузка...</div>';

  const fileUrl = noteFileUrl(note);
  try {
    const response = await fetch(fileUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const markdown = await response.text();
    if (version !== loadVersion) return;

    // Настройка marked
    if (typeof marked !== "undefined") {
      marked.setOptions({
        breaks: true,
        gfm: true,
      });
    }

    const html = marked.parse(markdown);
    contentDiv.innerHTML = html;

    // Подсветка кода
    if (typeof hljs !== "undefined") {
      contentDiv.querySelectorAll("pre code:not(.language-mermaid)").forEach((block) => {
        hljs.highlightElement(block);
      });
    }

    prepareMarkdown(contentDiv, note, fileUrl);
    if (note.path === TEXTBOOK_PATH) addChapterNavigation(contentDiv, note);
    await renderMermaid(contentDiv, version);
    if (version !== loadVersion) return;
    if (anchor) {
      document.getElementById(anchor)?.scrollIntoView();
    } else {
      document.getElementById("content").scrollTop = 0;
      window.scrollTo(0, 0);
    }
  } catch (error) {
    if (version !== loadVersion) return;
    activeRoute = "";
    console.error("Error loading note:", error);
    contentDiv.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; background: #fff3f3; border-radius: 8px; border: 1px solid #ffccc7;">
                <p style="color: #cf222e;">❌ Ошибка загрузки заметки</p>
                <p style="color: #57606a; font-size: 14px; margin-top: 8px;">Файл: ${escapeHtml(currentNote.file)}</p>
                <p style="color: #57606a; font-size: 12px; margin-top: 8px;">${escapeHtml(error.message)}</p>
                <p style="font-size: 12px; margin-top: 16px;">Путь: ${escapeHtml(fileUrl.pathname)}</p>
            </div>
        `;
  }
}

function prepareMarkdown(content, note, fileUrl) {
  const headingIds = new Set();
  content.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((heading) => {
    const baseId = heading.textContent.toLowerCase().trim()
      .replace(/[^\p{L}\p{N}_ -]/gu, "").replace(/ /g, "-");
    if (!baseId) return;
    let id = baseId;
    for (let suffix = 1; headingIds.has(id); suffix++) id = `${baseId}-${suffix}`;
    headingIds.add(id);
    heading.id = id;
  });

  content.querySelectorAll("img[src]").forEach((image) => {
    image.src = new URL(image.getAttribute("src"), fileUrl).href;
  });

  content.querySelectorAll("a[href]").forEach((link) => {
    const href = link.getAttribute("href");
    if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return;
    const target = new URL(href, fileUrl);
    const targetNote = href.startsWith("#")
      ? note
      : allNotes.find((candidate) => noteFileUrl(candidate).pathname === target.pathname
          && target.origin === fileUrl.origin);
    if (targetNote) {
      bindNoteLink(link, targetNote.id, decodeURIComponent(target.hash.slice(1)));
    } else {
      link.href = target.href;
    }
  });

  if (note.path.startsWith("notes/system_analyst/")) {
    content.querySelectorAll("table").forEach((table) => {
      const wrapper = document.createElement("div");
      wrapper.className = "course-table";
      table.before(wrapper);
      wrapper.append(table);
    });
    content.querySelectorAll("h2").forEach((heading) => {
      if (!/^Практическ(?:ое задание|ие задания)$/.test(heading.textContent.trim())) return;
      const exercise = document.createElement("section");
      exercise.className = "course-exercise";
      exercise.setAttribute("aria-labelledby", heading.id);
      heading.before(exercise);
      for (let item = heading; item && (item === heading || item.tagName !== "H2");) {
        const next = item.nextElementSibling;
        exercise.append(item);
        item = next;
      }
    });
  }
}

function addChapterNavigation(content, note) {
  const chapters = allNotes.filter((entry) => entry.path === TEXTBOOK_PATH);
  const position = chapters.indexOf(note);
  const header = document.createElement("div");
  header.className = "course-chapter-header";
  const label = document.createElement("span");
  label.textContent = position === 0 ? "Учебник" : position === chapters.length - 1
    ? "Разборы заданий" : `Глава ${position} из ${chapters.length - 2}`;
  header.append(label);
  if (position > 0) {
    const contents = document.createElement("a");
    contents.textContent = "Оглавление";
    bindNoteLink(contents, chapters[0].id);
    header.append(contents);
  }
  content.prepend(header);

  const navigation = document.createElement("nav");
  navigation.className = "course-chapter-nav";
  navigation.setAttribute("aria-label", "Переход между главами");
  for (const [direction, adjacentChapter] of [
    ["← Предыдущая", chapters[position - 1]],
    ["Следующая →", chapters[position + 1]],
  ]) {
    if (!adjacentChapter) continue;
    const link = document.createElement("a");
    const caption = document.createElement("span");
    caption.textContent = direction;
    link.append(caption, adjacentChapter.title.replace(/^\d+\. /, ""));
    bindNoteLink(link, adjacentChapter.id);
    navigation.append(link);
  }
  content.append(navigation);
}

async function renderMermaid(content, version) {
  const blocks = [...content.querySelectorAll("pre > code.language-mermaid")];
  if (!blocks.length) return;
  try {
    mermaidModule ??= import("https://cdn.jsdelivr.net/npm/mermaid@11.12.2/dist/mermaid.esm.min.mjs")
      .then(({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
        return mermaid;
      })
      .catch((error) => {
        mermaidModule = undefined;
        throw error;
      });
    const mermaid = await mermaidModule;
    for (const [index, block] of blocks.entries()) {
      if (version !== loadVersion) return;
      const { svg } = await mermaid.render(`note-diagram-${version}-${index}`, block.textContent);
      if (version !== loadVersion) return;
      const figure = document.createElement("figure");
      figure.className = "note-diagram";
      figure.innerHTML = svg;
      block.closest("pre").replaceWith(figure);
    }
  } catch (error) {
    console.warn("Не удалось отобразить Mermaid-диаграмму:", error);
  }
}

// Построение поискового индекса
async function buildSearchIndex() {
  searchIndex = [];
  async function indexNote(note) {
    try {
      const encodedFileName = encodeURIComponent(note.file);
      const response = await fetch(`${note.path}${encodedFileName}`);
      if (response.ok) {
        const content = await response.text();
        const plainText = content.replace(/[#*`_\[\]()]/g, "").slice(0, 500);
        searchIndex.push({
          id: note.id,
          title: note.title,
          content: content,
          excerpt: plainText.trim(),
          category: note.category,
        });
      }
    } catch (error) {
      console.error(`Error indexing ${note.file}:`, error);
    }
  }
  const batchSize = 8;
  for (let start = 0; start < allNotes.length; start += batchSize) {
    await Promise.all(allNotes.slice(start, start + batchSize).map(indexNote));
  }
  console.log(`Search index built: ${searchIndex.length} notes`);
}

// Поиск
function searchNotes(query) {
  if (!query.trim() || query.length < 2) return [];

  const searchTerm = query.toLowerCase().trim();
  const results = [];

  for (const note of searchIndex) {
    let score = 0;
    const titleLower = note.title.toLowerCase();
    const contentLower = note.content.toLowerCase();

    if (titleLower.includes(searchTerm)) {
      score += 20;
    }

    const occurrences = contentLower.split(searchTerm).length - 1;
    score += Math.min(occurrences, 15);

    if (score > 0) {
      let excerpt = note.excerpt;
      const index = contentLower.indexOf(searchTerm);
      if (index !== -1) {
        const start = Math.max(0, index - 60);
        const end = Math.min(contentLower.length, index + 100);
        excerpt =
          "..." + contentLower.slice(start, end).replace(/\n/g, " ") + "...";
      }

      results.push({
        ...note,
        score,
        excerpt: excerpt.length > 150 ? excerpt.slice(0, 150) + "..." : excerpt,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 8);
}

// Отображение результатов поиска
function showSearchResults(query) {
  const resultsContainer = document.getElementById("searchResults");
  const results = searchNotes(query);

  if (results.length === 0 || !query.trim() || query.length < 2) {
    resultsContainer.classList.remove("show");
    return;
  }

  resultsContainer.innerHTML = results
    .map(
      (result) => `
            <div class="search-result-item" data-id="${result.id}">
                <div class="search-result-title">${escapeHtml(result.title)}</div>
                <div class="search-result-excerpt">${escapeHtml(result.excerpt)}</div>
            </div>
        `,
    )
    .join("");

  resultsContainer.classList.add("show");

  document.querySelectorAll(".search-result-item").forEach((item) => {
    item.addEventListener("click", () => {
      loadNote(item.dataset.id);
      document.getElementById("searchInput").value = "";
      resultsContainer.classList.remove("show");
      closeSidebarOnMobile();
    });
  });
}

// Настройка обработчиков событий
function setupEventListeners() {
  window.addEventListener("hashchange", openLocation);
  const searchInput = document.getElementById("searchInput");
  const searchResults = document.getElementById("searchResults");
  const menuToggle = document.getElementById("menuToggle");
  const sidebar = document.getElementById("sidebar");
  const content = document.getElementById("content");

  let searchTimeout;
  searchInput.addEventListener("input", (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      showSearchResults(e.target.value);
    }, 300);
  });

  document.addEventListener("click", (e) => {
    if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
      searchResults.classList.remove("show");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      searchResults.classList.remove("show");
      searchInput.blur();
      closeSidebarOnMobile();
    }
  });

  // Бургер-меню - основной обработчик
  if (menuToggle && sidebar) {
    menuToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      sidebar.classList.toggle("open");
    });
  }

  // Закрываем меню при клике на контент на мобильных
  if (content) {
    content.addEventListener("click", () => {
      closeSidebarOnMobile();
    });
  }

  // Закрываем меню при изменении размера окна (если стало >768)
  window.addEventListener("resize", () => {
    if (
      window.innerWidth > 768 &&
      sidebar &&
      sidebar.classList.contains("open")
    ) {
      sidebar.classList.remove("open");
    }
  });
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}
