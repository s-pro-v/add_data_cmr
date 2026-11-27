try {
    try {
        const REPO_OWNER = "s-pro-v";
        const REPO_NAME = "cmr";
        const CSV_REPO_OWNER = "s-pro-v";
        const CSV_REPO_NAME = "kierunki";
        const CSV_FILE_PATH = "ListaKierunkow.csv";

        const REMOTE_AUTH_URL =
            "https://raw.githubusercontent.com/s-pro-v/json-lista/refs/heads/main/dev/auth.json";
        const REMOTE_PASS_URL =
            "https://raw.githubusercontent.com/s-pro-v/json-lista/refs/heads/main/pass.json";

        const RESOURCES = {
            kierunki: {
                file: "kierunki.json",
                label: "Kierunki",
                hasTypeFilter: true,
            },
            opisy: {
                file: "opisy.json",
                label: "Opisy towaru",
                hasTypeFilter: false,
            },
            opisy_spedycyjne: {
                file: "opisy-spedycyjne.json",
                label: "Opisy spedycyjne",
                hasTypeFilter: false,
            },
        };

        function fas(name, text = "") {
            return `<i class="fas fa-${name}"></i>${text ? ` ${text}` : ""}`;
        }

        let activeTab = "kierunki";
        let currentSha = null;
        let database = [];
        let draggedIndex = null;
        let encryptedTokenPayload = null;
        let editingOriginalKod = null;

        // Przełączanie motywu light/dark
        const themeToggleBtn = document.getElementById("themeToggle");

        function applyTheme(theme) {
            const root = document.documentElement;
            if (theme === "dark") {
                root.setAttribute("theme", "dark");
                themeToggleBtn.innerHTML = `${fas("moon")} MOTYW:DARK`;
            } else {
                root.removeAttribute("theme");
                themeToggleBtn.innerHTML = `${fas("sun")} MOTYW:LIGHT`;
            }
            localStorage.setItem("cmr_app_theme", theme);
        }

        const savedTheme = localStorage.getItem("cmr_app_theme") || "dark";
        applyTheme(savedTheme);

        themeToggleBtn.addEventListener("click", () => {
            const root = document.documentElement;
            root.classList.add("theme-switching");

            const currentTheme = root.getAttribute("theme") === "dark" ? "dark" : "light";
            applyTheme(currentTheme === "dark" ? "light" : "dark");

            window.getComputedStyle(root).cssText;

            setTimeout(() => {
                root.classList.remove("theme-switching");
            }, 50);
        });

        const xorKeyInput = document.getElementById("xorKey");
        const btnDecrypt = document.getElementById("btnDecrypt");
        const btnFetchRemotePass = document.getElementById("btnFetchRemotePass");
        const tokenInput = document.getElementById("ghToken");
        const apiStatus = document.getElementById("apiStatus");
        const btnSubmit = document.getElementById("btnSubmit");
        const tableHead = document.getElementById("tableHead");
        const tableBody = document.getElementById("tableBody");
        const counterEl = document.getElementById("counter");
        const searchInput = document.getElementById("searchInput");
        const filterType = document.getElementById("filterType");
        const recordForm = document.getElementById("recordForm");
        const formTitle = document.getElementById("formTitle");
        const listTitle = document.getElementById("listTitle");
        const editingIndexInput = document.getElementById("editingIndex");
        const btnCancelEdit = document.getElementById("btnCancelEdit");
        const duplicateHint = document.getElementById("duplicateHint");
        const syncCsvCheckbox = document.getElementById("syncCsvCheckbox");
        const btnDownloadCsv = document.getElementById("btnDownloadCsv");

        const fieldsKierunki = document.getElementById("fieldsKierunki");
        const fieldsOpisy = document.getElementById("fieldsOpisy");
        const fieldsSpedycja = document.getElementById("fieldsSpedycja");

        const adresInput = document.getElementById("adres");
        const kodInput = document.getElementById("kod");
        const typInput = document.getElementById("typ");
        const opisTextInput = document.getElementById("opisText");
        const spedOpisInput = document.getElementById("spedOpis");

        const modal = document.getElementById("customModal");
        const modalTitle = document.getElementById("modalTitle");
        const modalMsg = document.getElementById("modalMessage");
        const modalBtnConfirm = document.getElementById("modalBtnConfirm");
        const modalBtnCancel = document.getElementById("modalBtnCancel");

        function showConfirm(title, message) {
            return new Promise((resolve) => {
                modalTitle.innerHTML = `${fas("exclamation-triangle")} ${escapeHtml(title)}`;
                modalMsg.textContent = message;
                modal.style.display = "flex";

                const handleConfirm = () => {
                    cleanup();
                    resolve(true);
                };
                const handleCancel = () => {
                    cleanup();
                    resolve(false);
                };
                const cleanup = () => {
                    modal.style.display = "none";
                    modalBtnConfirm.removeEventListener("click", handleConfirm);
                    modalBtnCancel.removeEventListener("click", handleCancel);
                };

                modalBtnConfirm.addEventListener("click", handleConfirm);
                modalBtnCancel.addEventListener("click", handleCancel);
            });
        }

        // Bezpieczne odkodowywanie Base64 (wsparcie UTF-8)
        function decodeBase64Safe(str) {
            if (!str) return "";
            const cleaned = str.trim().replace(/\s/g, "");
            try {
                return decodeURIComponent(escape(atob(cleaned)));
            } catch (e) {
                return atob(cleaned);
            }
        }

        // Dekoder 1:1 zgodny z logiką XOR
        function xorDecrypt(cipherBase64, keyStr) {
            if (!cipherBase64 || !keyStr) return "";
            try {
                const decoded = atob(cipherBase64.trim());
                let result = "";
                for (let i = 0; i < decoded.length; i++) {
                    result += String.fromCharCode(
                        decoded.charCodeAt(i) ^ keyStr.charCodeAt(i % keyStr.length),
                    );
                }
                return result;
            } catch (e) {
                throw new Error("Nieprawidłowy ciąg Base64.");
            }
        }

        // FORMATOWANIE CSV: KOD,"ADRES_WIELOLINIJKOWY",TYP,TYP
        function formatCsvRecord(kod, adres, typ) {
            const cleanKod = (kod || "").trim();
            const cleanAdres = (adres || "").trim().replace(/"/g, '""');
            const cleanTyp = (typ || "NATIONAL").trim();
            return `${cleanKod},"${cleanAdres}",${cleanTyp},${cleanTyp}`;
        }

        // Parser wielolinijkowego pliku CSV uwzględniający cudzysłowy
        function parseCsvRecords(csvText) {
            if (!csvText) return [];
            const records = [];
            let currentField = '';
            let currentFields = [];
            let insideQuotes = false;

            for (let i = 0; i < csvText.length; i++) {
                const char = csvText[i];
                const nextChar = csvText[i + 1];

                if (char === '"') {
                    if (insideQuotes && nextChar === '"') {
                        currentField += '"';
                        i++;
                    } else {
                        insideQuotes = !insideQuotes;
                    }
                } else if (char === ',' && !insideQuotes) {
                    currentFields.push(currentField);
                    currentField = '';
                } else if ((char === '\r' || char === '\n') && !insideQuotes) {
                    if (char === '\r' && nextChar === '\n') i++;
                    currentFields.push(currentField);
                    if (currentFields.some(f => f.trim().length > 0)) {
                        records.push(currentFields);
                    }
                    currentFields = [];
                    currentField = '';
                } else {
                    currentField += char;
                }
            }
            if (currentField || currentFields.length > 0) {
                currentFields.push(currentField);
                if (currentFields.some(f => f.trim().length > 0)) {
                    records.push(currentFields);
                }
            }
            return records;
        }

        // Synchronizacja wpisów z repozytorium CSV: s-pro-v/kierunki/ListaKierunkow.csv
        async function syncWithCsvRepo(action, entryData, oldKod = null) {
            const token = tokenInput.value.trim();
            if (!token) return false;

            const url = `https://api.github.com/repos/${CSV_REPO_OWNER}/${CSV_REPO_NAME}/contents/${CSV_FILE_PATH}`;
            setStatus(`Synchronizacja z ${CSV_FILE_PATH}...`, "loading");

            try {
                let existingContent = "";
                let sha = null;

                const getRes = await fetch(url, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                        Accept: "application/vnd.github+json"
                    },
                    cache: "no-store"
                });

                if (getRes.ok) {
                    const fileData = await getRes.json();
                    sha = fileData.sha;
                    existingContent = base64ToUtf8(fileData.content);
                } else if (getRes.status !== 404) {
                    const err = await getRes.json();
                    throw new Error(`Błąd pobierania CSV: ${err.message || getRes.status}`);
                }

                const parsedRows = parseCsvRecords(existingContent);
                const targetKod = (oldKod || (entryData ? entryData.kod : "")).trim().toUpperCase();
                let updatedRows = parsedRows.filter(row => {
                    const codeInRow = (row[0] || "").trim().toUpperCase();
                    return codeInRow !== targetKod;
                });

                if (action === "upsert" && entryData) {
                    const newRow = [
                        entryData.kod.trim(),
                        entryData.adres.trim(),
                        entryData.typ.trim(),
                        entryData.typ.trim()
                    ];
                    updatedRows.push(newRow);
                }

                const finalCsvText = updatedRows
                    .map(row => formatCsvRecord(row[0], row[1], row[2]))
                    .join("\n") + "\n";

                const commitMessage = action === "delete"
                    ? `[CSV] Usunięto kierunek: ${targetKod}`
                    : `[CSV] Aktualizacja kierunku: ${entryData.kod} (${entryData.typ})`;

                const putRes = await fetch(url, {
                    method: "PUT",
                    headers: {
                        Authorization: `Bearer ${token}`,
                        Accept: "application/vnd.github+json",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        message: commitMessage,
                        content: utf8ToBase64(finalCsvText),
                        sha: sha || undefined
                    })
                });

                if (!putRes.ok) {
                    const err = await putRes.json();
                    throw new Error(`Zapis CSV nie powiódł się: ${err.message || putRes.status}`);
                }

                const successMsg = action === "delete"
                    ? `Usunięto z kierunki.json oraz z ${CSV_FILE_PATH}!`
                    : `Zapisano w kierunki.json oraz dodano do ${CSV_FILE_PATH}!`;
                setStatus(successMsg, "ok");

                return true;
            } catch (err) {
                console.error("Błąd CSV sync:", err);
                setStatus(`Błąd CSV: ${err.message}`, "err");
                return false;
            }
        }

        // Eksport lokalny CSV
        btnDownloadCsv.addEventListener("click", () => {
            if (activeTab !== "kierunki") {
                alert("Generowanie CSV jest dostępne tylko dla bazy Kierunków.");
                return;
            }
            if (!database || database.length === 0) {
                alert("Brak kierunków do wyeksportowania!");
                return;
            }

            const csvContent = database
                .map(item => formatCsvRecord(item.kod, item.adres, item.typ))
                .join("\n") + "\n";

            const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = CSV_FILE_PATH;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            setStatus(`Pobrano plik ${CSV_FILE_PATH}`, "ok");
        });

        // Pobieranie i odkodowywanie hasła z pass.json
        async function fetchAndDecodePassword(autoUnlock = false) {
            setStatus("Pobieranie i odkodowywanie hasła z pass.json...", "loading");

            try {
                const res = await fetch(REMOTE_PASS_URL, { cache: "no-store" });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();

                let rawEncodedPass = null;

                if (Array.isArray(data)) {
                    for (let i = data.length - 1; i >= 0; i--) {
                        const item = data[i];
                        if (typeof item === "string") {
                            rawEncodedPass = item;
                            break;
                        } else if (item && typeof item === "object") {
                            rawEncodedPass =
                                item.pass ||
                                item.password ||
                                item.haslo ||
                                item.key ||
                                Object.values(item)[0];
                            if (rawEncodedPass) break;
                        }
                    }
                } else if (typeof data === "string") {
                    rawEncodedPass = data;
                } else if (data && typeof data === "object") {
                    rawEncodedPass =
                        data.pass ||
                        data.password ||
                        data.haslo ||
                        data.key ||
                        Object.values(data)[0];
                }

                if (!rawEncodedPass) {
                    throw new Error("Nie znaleziono hasła w strukturze pass.json.");
                }

                const decodedPassword = decodeBase64Safe(String(rawEncodedPass)).trim();
                xorKeyInput.value = decodedPassword;

                setStatus("Wpisz hasło do tokena lub pobierz je z pass.json!", "err");

                if (autoUnlock) {
                    await unlockToken();
                }

                return decodedPassword;
            } catch (err) {
                console.error("Błąd pobierania pass.json:", err);
                setStatus(`Błąd pobierania pass.json: ${err.message}`, "err");
                return null;
            }
        }

        async function unlockToken() {
            const password = xorKeyInput.value.trim();
            if (!password) {
                setStatus("Wpisz hasło do tokena!", "err");
                return;
            }

            setStatus("Pobieranie...", "loading");

            try {
                const res = await fetch(REMOTE_AUTH_URL, { cache: "no-store" });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();

                encryptedTokenPayload = null;

                if (Array.isArray(data)) {
                    for (let i = data.length - 1; i >= 0; i--) {
                        if (data[i] && data[i].add_kierunek) {
                            encryptedTokenPayload = data[i].add_kierunek;
                            break;
                        }
                    }
                } else if (data && typeof data === "object") {
                    encryptedTokenPayload = data.add_kierunek || null;
                }
            } catch (err) {
                console.error("Błąd pobierania auth.json:", err);
                setStatus("Nie udało się pobrać pliku auth.json z GitHuba.", "err");
                return;
            }

            if (!encryptedTokenPayload) {
                setStatus("Brak klucza 'add_kierunek' w pliku auth.json.", "err");
                return;
            }

            try {
                const token = xorDecrypt(encryptedTokenPayload, password).trim();

                if (token && token.length >= 20) {
                    tokenInput.value = token;
                    localStorage.setItem("gh_token_cmr", token);
                    setStatus("Token odszyfrowany pomyślnie! Pobieranie bazy...", "ok");
                    btnSubmit.disabled = false;
                    fetchCurrentResource();
                } else {
                    setStatus("Błędne hasło! Sprawdź.", "err");
                }
            } catch (err) {
                console.error(err);
                setStatus(`Błąd deszyfrowania: ${err.message}`, "err");
            }
        }

        btnDecrypt.addEventListener("click", unlockToken);

        if (btnFetchRemotePass) {
            btnFetchRemotePass.addEventListener("click", () => fetchAndDecodePassword(true));
        }
        xorKeyInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") unlockToken();
        });

        const savedToken = localStorage.getItem("gh_token_cmr");
        if (savedToken) tokenInput.value = savedToken;

        document.getElementById("btnSaveToken").addEventListener("click", () => {
            const val = tokenInput.value.trim();
            if (val) {
                localStorage.setItem("gh_token_cmr", val);
                setStatus("Zapisano token.", "ok");
            } else {
                localStorage.removeItem("gh_token_cmr");
                setStatus("Wyczyszczono token.", "err");
            }
        });

        function setStatus(msg, type) {
            apiStatus.innerHTML = `<span class="status-badge status-${type}">${escapeHtml(msg)}</span>`;
        }

        function utf8ToBase64(str) {
            const bytes = new TextEncoder().encode(str);
            const binString = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
            return window.btoa(binString);
        }

        function base64ToUtf8(base64) {
            const cleanBase64 = base64.replace(/\s/g, "");
            const binString = window.atob(cleanBase64);
            const bytes = Uint8Array.from(binString, (char) => char.charCodeAt(0));
            return new TextDecoder().decode(bytes);
        }

        async function fetchCurrentResource() {
            const token = tokenInput.value.trim();
            if (!token) {
                setStatus(
                    "Brak aktywnego tokena GitHub! Odszyfruj token lub wprowadź go ręcznie.",
                    "err",
                );
                return;
            }

            const config = RESOURCES[activeTab];
            const url = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${config.file}`;

            setStatus(`Pobieranie ${config.file}...`, "loading");
            btnSubmit.disabled = true;

            try {
                const res = await fetch(url, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                        Accept: "application/vnd.github+json",
                    },
                    cache: "no-store",
                });

                if (!res.ok) {
                    if (res.status === 404) {
                        currentSha = null;
                        database = [];
                        setStatus(
                            `Plik ${config.file} nie istnieje w repozytorium. Zostanie utworzony przy pierwszym zapisie.`,
                            "ok",
                        );
                        btnSubmit.disabled = false;
                        render();
                        return;
                    }
                    throw new Error(`HTTP ${res.status}: ${res.statusText}`);
                }

                const data = await res.json();
                currentSha = data.sha;

                const jsonString = base64ToUtf8(data.content);
                const sanitized = jsonString.replace(/,\s*([\]}])/g, "$1");
                database = JSON.parse(sanitized);

                if (!Array.isArray(database)) {
                    database = [];
                }

                setStatus(`Załadowano ${config.file} (${database.length} wpisów).`, "ok");
                btnSubmit.disabled = false;
                render();
                validateDuplicate();
            } catch (err) {
                console.error(err);
                setStatus(`Błąd pobierania: ${err.message}`, "err");
                database = [];
                render();
            }
        }

        async function syncWithGitHub(updatedDatabase, commitMsg) {
            const token = tokenInput.value.trim();
            if (!token) {
                setStatus("Brak tokena GitHub!", "err");
                return false;
            }

            const config = RESOURCES[activeTab];
            const url = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${config.file}`;

            btnSubmit.disabled = true;
            setStatus(`Wysyłanie zmian do ${config.file}...`, "loading");

            const jsonString = JSON.stringify(updatedDatabase, null, 2);
            const contentBase64 = utf8ToBase64(jsonString);

            const bodyPayload = {
                message: commitMsg,
                content: contentBase64,
            };
            if (currentSha) bodyPayload.sha = currentSha;

            try {
                const res = await fetch(url, {
                    method: "PUT",
                    headers: {
                        Authorization: `Bearer ${token}`,
                        Accept: "application/vnd.github+json",
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(bodyPayload),
                });

                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({}));
                    throw new Error(errJson.message || `Błąd HTTP ${res.status}`);
                }

                const result = await res.json();
                currentSha = result.content.sha;
                database = updatedDatabase;

                setStatus(`Zapisano ${config.file} w repozytorium!`, "ok");
                btnSubmit.disabled = false;
                render();
                return true;
            } catch (err) {
                console.error(err);
                setStatus(`Błąd zapisu: ${err.message}`, "err");
                btnSubmit.disabled = false;
                return false;
            }
        }

        function validateDuplicate() {
            const editIdx =
                editingIndexInput.value !== "" ? parseInt(editingIndexInput.value, 10) : -1;
            let isDuplicate = false;
            let hasValue = false;

            if (activeTab === "kierunki") {
                const currentKod = kodInput.value.trim().toUpperCase();
                hasValue = Boolean(currentKod);
                if (hasValue) {
                    isDuplicate = database.some((item, idx) => {
                        if (idx === editIdx) return false;
                        return (item.kod || "").toUpperCase() === currentKod;
                    });
                }
            } else if (activeTab === "opisy") {
                const currentText = opisTextInput.value.trim().toLowerCase();
                hasValue = Boolean(currentText);
                if (hasValue) {
                    isDuplicate = database.some((item, idx) => {
                        if (idx === editIdx) return false;
                        return String(item).trim().toLowerCase() === currentText;
                    });
                }
            } else if (activeTab === "opisy_spedycyjne") {
                const currentText = spedOpisInput.value.trim().toLowerCase();
                hasValue = Boolean(currentText);
                if (hasValue) {
                    isDuplicate = database.some((item, idx) => {
                        if (idx === editIdx) return false;
                        return (item.opis || "").trim().toLowerCase() === currentText;
                    });
                }
            }

            if (!hasValue) {
                duplicateHint.style.display = "none";
                btnSubmit.disabled = true;
                return false;
            }

            if (isDuplicate) {
                duplicateHint.style.display = "block";
                btnSubmit.disabled = true;
                return true;
            } else {
                duplicateHint.style.display = "none";
                btnSubmit.disabled = false;
                return false;
            }
        }

        adresInput.addEventListener("input", () => {
            if (activeTab === "kierunki") {
                const firstLine = adresInput.value.trim().split("\n")[0] || "";
                kodInput.value = firstLine.trim().toUpperCase();
                validateDuplicate();
            }
        });

        opisTextInput.addEventListener("input", validateDuplicate);
        spedOpisInput.addEventListener("input", validateDuplicate);

        function switchTab(newTab) {
            if (activeTab === newTab) return;
            activeTab = newTab;

            document.querySelectorAll(".tab-btn").forEach((btn) => {
                btn.classList.toggle("active", btn.dataset.tab === newTab);
            });

            fieldsKierunki.classList.toggle("d-none", newTab !== "kierunki");
            fieldsOpisy.classList.toggle("d-none", newTab !== "opisy");
            fieldsSpedycja.classList.toggle("d-none", newTab !== "opisy_spedycyjne");

            filterType.style.display = RESOURCES[newTab].hasTypeFilter ? "block" : "none";
            btnDownloadCsv.style.display = newTab === "kierunki" ? "inline-flex" : "none";
            listTitle.innerHTML = `${fas("database")} Baza: ${RESOURCES[newTab].label}`;

            resetForm();
            if (tokenInput.value.trim()) {
                fetchCurrentResource();
            }
        }

        document.querySelectorAll(".tab-btn").forEach((btn) => {
            btn.addEventListener("click", () => switchTab(btn.dataset.tab));
        });

        async function moveItem(index, direction) {
            const newIndex = index + direction;
            if (newIndex < 0 || newIndex >= database.length) return;

            const updatedDb = [...database];
            const temp = updatedDb[index];
            updatedDb[index] = updatedDb[newIndex];
            updatedDb[newIndex] = temp;

            await syncWithGitHub(
                updatedDb,
                `[opisy] Zmiana kolejności: pozycja ${index + 1} -> ${newIndex + 1}`,
            );
        }

        async function moveItemTo(fromIndex, toIndex) {
            if (
                fromIndex === toIndex ||
                fromIndex < 0 ||
                toIndex < 0 ||
                fromIndex >= database.length ||
                toIndex >= database.length
            )
                return;

            const updatedDb = [...database];
            const [movedItem] = updatedDb.splice(fromIndex, 1);
            updatedDb.splice(toIndex, 0, movedItem);

            await syncWithGitHub(
                updatedDb,
                `[opisy] Zmiana kolejności (D&D): z pozycji ${fromIndex + 1} na ${toIndex + 1}`,
            );
        }

        function render() {
            const q = searchInput.value.trim().toLowerCase();
            const type = filterType.value;

            if (activeTab === "kierunki") {
                tableHead.innerHTML = `
                <tr>
                    <th style="width: 130px;">Kod</th>
                    <th style="width: 130px;">Typ</th>
                    <th>Adres</th>
                    <th style="width: 200px;">Akcje</th>
                </tr>
            `;
            } else if (activeTab === "opisy") {
                tableHead.innerHTML = `
                <tr>
                    <th style="width: 70px;">#</th>
                    <th>Treść opisu towaru</th>
                    <th style="width: 280px;">Akcje / Kolejność</th>
                </tr>
            `;
            } else if (activeTab === "opisy_spedycyjne") {
                tableHead.innerHTML = `
                <tr>
                    <th style="width: 70px;">ID</th>
                    <th>Instrukcja spedycyjna</th>
                    <th style="width: 200px;">Akcje</th>
                </tr>
            `;
            }

            const indexedDatabase = database.map((item, originalIndex) => ({
                item,
                originalIndex,
            }));

            const filtered = indexedDatabase.filter(({ item }) => {
                if (activeTab === "kierunki") {
                    const matchesQuery =
                        (item.kod && item.kod.toLowerCase().includes(q)) ||
                        (item.adres && item.adres.toLowerCase().includes(q));
                    const matchesType = !type || item.typ === type;
                    return matchesQuery && matchesType;
                } else if (activeTab === "opisy") {
                    return String(item).toLowerCase().includes(q);
                } else if (activeTab === "opisy_spedycyjne") {
                    const text = (item.opis || "") + " " + (item.id || "");
                    return text.toLowerCase().includes(q);
                }
                return true;
            });

            counterEl.textContent = `Wyświetlono: ${filtered.length} z ${database.length}`;
            tableBody.innerHTML = "";

            if (filtered.length === 0) {
                const cols = activeTab === "kierunki" ? 4 : 3;
                tableBody.innerHTML = `<tr class="table-empty"><td colspan="${cols}">${fas("inbox")} Brak pasujących wpisów</td></tr>`;
                return;
            }

            const isSearching = q.length > 0;
            const editIdx = getEditingIndex();

            filtered.forEach(({ item, originalIndex }) => {
                const tr = document.createElement("tr");
                tr.dataset.idx = String(originalIndex);

                if (activeTab === "kierunki") {
                    const badgeClass = item.typ === "NATIONAL" ? "badge-nat" : "badge-int";
                    tr.innerHTML = `
                    <td><strong>${escapeHtml(item.kod || "")}</strong></td>
                    <td><span class="badge ${badgeClass}">${escapeHtml(item.typ || "")}</span></td>
                    <td><pre>${escapeHtml(item.adres || "")}</pre></td>
                    <td>
                        <div class="actions-col">
                            <button class="btn-action btn-edit" data-idx="${originalIndex}" title="Edytuj">${fas("pen")}</button>
                            <button class="btn-action btn-danger" data-idx="${originalIndex}" title="Usuń">${fas("trash")}</button>
                        </div>
                    </td>
                `;
                } else if (activeTab === "opisy") {
                    const isFirst = originalIndex === 0;
                    const isLast = originalIndex === database.length - 1;

                    if (!isSearching) {
                        tr.classList.add("draggable-row");
                        tr.setAttribute("draggable", "true");
                    }

                    tr.innerHTML = `
                    <td>
                        <span class="drag-handle" title="Przeciągnij, aby zmienić kolejność">${!isSearching ? `${fas("grip-vertical")} ` : ""}<strong style="color: var(--text-muted);">${originalIndex + 1}</strong></span>
                    </td>
                    <td><pre>${escapeHtml(String(item))}</pre></td>
                    <td>
                        <div class="actions-col">
                            <button class="btn-action btn-move btn-move-up" data-idx="${originalIndex}" ${isFirst || isSearching ? "disabled" : ""} title="Przesuń w górę">${fas("chevron-up")}</button>
                            <button class="btn-action btn-move btn-move-down" data-idx="${originalIndex}" ${isLast || isSearching ? "disabled" : ""} title="Przesuń w dół">${fas("chevron-down")}</button>
                            <button class="btn-action btn-edit" data-idx="${originalIndex}" title="Edytuj">${fas("pen")}</button>
                            <button class="btn-action btn-danger" data-idx="${originalIndex}" title="Usuń">${fas("trash")}</button>
                        </div>
                    </td>
                `;
                } else if (activeTab === "opisy_spedycyjne") {
                    tr.innerHTML = `
                    <td><strong>#${escapeHtml(String(item.id || ""))}</strong></td>
                    <td><pre>${escapeHtml(item.opis || "")}</pre></td>
                    <td>
                        <div class="actions-col">
                            <button class="btn-action btn-edit" data-idx="${originalIndex}" title="Edytuj">${fas("pen")}</button>
                            <button class="btn-action btn-danger" data-idx="${originalIndex}" title="Usuń">${fas("trash")}</button>
                        </div>
                    </td>
                `;
                }

                tableBody.appendChild(tr);
            });

            markEditingRow(editIdx);
        }

        function getEditingIndex() {
            return editingIndexInput.value !== ""
                ? parseInt(editingIndexInput.value, 10)
                : -1;
        }

        function markEditingRow(idx) {
            tableBody.querySelectorAll("tr.row-editing").forEach((el) => {
                el.classList.remove("row-editing");
            });
            tableBody.querySelectorAll(".btn-edit.is-editing").forEach((el) => {
                el.classList.remove("is-editing");
                el.innerHTML = fas("pen");
            });
            if (idx < 0) return;

            const tr = tableBody.querySelector(`tr[data-idx="${idx}"]`);
            if (!tr) return;
            tr.classList.add("row-editing");
            const btn = tr.querySelector(".btn-edit");
            if (btn) {
                btn.classList.add("is-editing");
                btn.innerHTML = fas("pen-to-square");
            }
        }

        tableBody.addEventListener("dragstart", (e) => {
            const tr = e.target.closest("tr.draggable-row");
            if (!tr) return;
            draggedIndex = parseInt(tr.dataset.idx, 10);
            e.dataTransfer.effectAllowed = "move";
            tr.style.opacity = "0.5";
        });

        tableBody.addEventListener("dragend", (e) => {
            const tr = e.target.closest("tr.draggable-row");
            if (tr) tr.style.opacity = "1";
            document
                .querySelectorAll("tr.drag-over")
                .forEach((el) => el.classList.remove("drag-over"));
        });

        tableBody.addEventListener("dragover", (e) => {
            e.preventDefault();
            const tr = e.target.closest("tr.draggable-row");
            if (tr) {
                e.dataTransfer.dropEffect = "move";
                tr.classList.add("drag-over");
            }
        });

        tableBody.addEventListener("dragleave", (e) => {
            const tr = e.target.closest("tr.draggable-row");
            if (tr) tr.classList.remove("drag-over");
        });

        tableBody.addEventListener("drop", async (e) => {
            e.preventDefault();
            const tr = e.target.closest("tr.draggable-row");
            if (!tr) return;
            tr.classList.remove("drag-over");
            const targetIndex = parseInt(tr.dataset.idx, 10);

            if (draggedIndex !== null && targetIndex !== draggedIndex) {
                await moveItemTo(draggedIndex, targetIndex);
            }
            draggedIndex = null;
        });

        tableBody.addEventListener("click", async (e) => {
            const target = e.target.closest("button");
            if (!target) return;
            const idxStr = target.dataset.idx;
            if (idxStr === undefined) return;
            const idx = parseInt(idxStr, 10);

            if (target.classList.contains("btn-edit")) {
                startEdit(idx);
            } else if (target.classList.contains("btn-danger")) {
                await deleteItem(idx);
            } else if (target.classList.contains("btn-move-up")) {
                await moveItem(idx, -1);
            } else if (target.classList.contains("btn-move-down")) {
                await moveItem(idx, 1);
            }
        });

        function startEdit(idx) {
            const item = database[idx];
            if (item === undefined) return;

            editingIndexInput.value = idx;
            formTitle.innerHTML = `<span>${fas("pen")} Edycja wpisu</span>`;
            btnSubmit.innerHTML = `${fas("sync")} Zaktualizuj i wyślij`;
            btnCancelEdit.classList.remove("d-none");

            if (activeTab === "kierunki") {
                adresInput.value = item.adres || "";
                kodInput.value = item.kod || "";
                typInput.value = item.typ || "NATIONAL";
                editingOriginalKod = item.kod || "";
            } else if (activeTab === "opisy") {
                opisTextInput.value = String(item);
            } else if (activeTab === "opisy_spedycyjne") {
                spedOpisInput.value = item.opis || "";
            }

            markEditingRow(idx);
            validateDuplicate();
            window.scrollTo({ top: 0, behavior: "smooth" });
        }

        function resetForm() {
            recordForm.reset();
            editingIndexInput.value = "";
            editingOriginalKod = null;
            kodInput.value = "";
            formTitle.innerHTML = `<span>${fas("plus")} Dodaj: ${RESOURCES[activeTab].label}</span>`;
            btnSubmit.innerHTML = `${fas("paper-plane")} Wyślij do GitHub`;
            btnCancelEdit.classList.add("d-none");
            duplicateHint.style.display = "none";
            markEditingRow(-1);
            validateDuplicate();
        }

        btnCancelEdit.addEventListener("click", resetForm);

        recordForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (validateDuplicate()) return;

            const editIdx =
                editingIndexInput.value !== "" ? parseInt(editingIndexInput.value, 10) : -1;
            let newEntry;
            let summaryText = "";

            if (activeTab === "kierunki") {
                const kod = kodInput.value.trim().toUpperCase();
                const typ = typInput.value;
                const adres = adresInput.value.trim();
                if (!kod) {
                    alert("Pierwsza linijka adresu nie może być pusta!");
                    return;
                }
                newEntry = { kod, typ, adres };
                summaryText = kod;
            } else if (activeTab === "opisy") {
                newEntry = opisTextInput.value.trim();
                if (!newEntry) return;
                summaryText = newEntry.substring(0, 20);
            } else if (activeTab === "opisy_spedycyjne") {
                const opis = spedOpisInput.value.trim();
                if (!opis) return;

                if (editIdx >= 0) {
                    newEntry = { id: database[editIdx].id, opis };
                } else {
                    const maxId = database.reduce((max, cur) => {
                        const curId =
                            typeof cur.id === "number" ? cur.id : parseInt(cur.id, 10) || 0;
                        return Math.max(max, curId);
                    }, 0);
                    newEntry = { id: maxId + 1, opis };
                }
                summaryText = `ID #${newEntry.id}`;
            }

            let updatedDb;
            let commitMsg;

            if (editIdx >= 0) {
                updatedDb = database.map((item, idx) =>
                    idx === editIdx ? newEntry : item,
                );
                commitMsg = `[${activeTab}] Zaktualizowano wpis: ${summaryText}`;
            } else {
                updatedDb = [newEntry, ...database];
                commitMsg = `[${activeTab}] Dodano nowy wpis: ${summaryText}`;
            }

            // 1. Zapis do głównego repozytorium JSON (cmr)
            const ok = await syncWithGitHub(updatedDb, commitMsg);

            // 2. Jeśli dodajemy kierunek i opcja CSV jest aktywna -> wyślij do s-pro-v/kierunki/ListaKierunkow.csv
            if (ok && activeTab === "kierunki" && syncCsvCheckbox && syncCsvCheckbox.checked) {
                await syncWithCsvRepo("upsert", newEntry, editingOriginalKod);
            }

            if (ok) resetForm();
        });

        async function deleteItem(idx) {
            const item = database[idx];
            if (item === undefined) return;

            let desc = "";
            if (activeTab === "kierunki") desc = item.kod;
            else if (activeTab === "opisy") desc = String(item).substring(0, 25) + "...";
            else if (activeTab === "opisy_spedycyjne") desc = `ID #${item.id}`;

            const ok = await showConfirm(
                "Usuwanie wpisu",
                `Czy na pewno chcesz usunąć wpis "${desc}" z pliku ${RESOURCES[activeTab].file}? ${activeTab === "kierunki" && syncCsvCheckbox && syncCsvCheckbox.checked ? "Zostanie usunięty również z ListaKierunkow.csv." : ""}`,
            );
            if (!ok) return;

            const updatedDb = database.filter((_, i) => i !== idx);
            const success = await syncWithGitHub(updatedDb, `[${activeTab}] Usunięto wpis: ${desc}`);

            if (success && activeTab === "kierunki" && syncCsvCheckbox && syncCsvCheckbox.checked) {
                await syncWithCsvRepo("delete", null, item.kod);
            }
        }

        function escapeHtml(text) {
            if (!text) return "";
            return String(text).replace(
                /[&<>"']/g,
                (m) =>
                    ({
                        "&": "&amp;",
                        "<": "&lt;",
                        ">": "&gt;",
                        '"': "&quot;",
                        "'": "&#039;",
                    })[m],
            );
        }

        document
            .getElementById("btnFetch")
            .addEventListener("click", fetchCurrentResource);
        searchInput.addEventListener("input", render);
        filterType.addEventListener("change", render);

        // Inicjalne pobranie tokena w tle
        (async () => {
            try {
                const res = await fetch(REMOTE_AUTH_URL, { cache: "no-store" });
                if (res.ok) {
                    const data = await res.json();
                    if (Array.isArray(data)) {
                        for (let i = data.length - 1; i >= 0; i--) {
                            if (data[i] && data[i].add_kierunek) {
                                encryptedTokenPayload = data[i].add_kierunek;
                                break;
                            }
                        }
                    }
                }
            } catch (e) { }

            if (!savedToken) {
                await fetchAndDecodePassword(true);
            }
        })();

        if (savedToken) {
            fetchCurrentResource();
        }

    } catch (e) {
        console.error("JavaScript Error:", e);
    }
} catch (e) {
    console.error("JavaScript Error:", e);
}