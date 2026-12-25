const DB_VERSION = 5;

// Open (or create) database and object store
function DB_OPEN_INTERNAL(dbName = "AppDB", storeName = "store") {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, DB_VERSION);

    request.onupgradeneeded = function (event) {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName, { keyPath: "id" });
      }
    };

    request.onsuccess = function (event) {
      const db = event.target.result;

      // Safety check for old/corrupted databases
      if (!db.objectStoreNames.contains(storeName)) {
        db.close();

        const deleteRequest = indexedDB.deleteDatabase(dbName);

        deleteRequest.onsuccess = function () {
          // Reopen after reset
          const reopenRequest = indexedDB.open(dbName, DB_VERSION);

          reopenRequest.onupgradeneeded = function (event) {
            const newDb = event.target.result;

            if (!newDb.objectStoreNames.contains(storeName)) {
              newDb.createObjectStore(storeName, { keyPath: "id" });
            }
          };

          reopenRequest.onsuccess = function (event) {
            resolve(event.target.result);
          };

          reopenRequest.onerror = function () {
            reject("Failed to recreate IndexedDB");
          };
        };

        deleteRequest.onerror = function () {
          reject("Failed to reset IndexedDB");
        };

        return;
      }

      resolve(db);
    };

    request.onerror = function () {
      reject("IndexedDB error");
    };
  });
}

// Save or update data in given store
async function DB_SET(
  storeKey,
  data,
  dbName = "AppDB",
  storeName = "store",
  expiryHours = null,
) {
  const db = await DB_OPEN_INTERNAL(dbName, storeName);

  if (!db.objectStoreNames.contains(storeName)) {
    throw new Error(
      `IndexedDB store '${storeName}' not found in database '${dbName}'`,
    );
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);

    store.put({
      id: storeKey,
      data,
      expiresAt:
        expiryHours !== null && expiryHours !== undefined
          ? Date.now() + expiryHours * 60 * 60 * 1000
          : null,
    });

    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function DB_GET(
  storeKey,
  dbName = "AppDB",
  storeName = "store",
  strict = false,
) {
  const db = await DB_OPEN_INTERNAL(dbName, storeName);

  if (!db.objectStoreNames.contains(storeName)) {
    throw new Error(
      `IndexedDB store '${storeName}' not found in database '${dbName}'`,
    );
  }

  return new Promise((resolve) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.get(storeKey);

    request.onsuccess = async function () {
      const record = request.result;

      if (!record) {
        resolve(null);
        return;
      }

      if (record.expiresAt && Date.now() > record.expiresAt) {
        await DB_DELETE(storeKey, dbName, storeName);
        resolve(null);
        return;
      }

      resolve(record.data);
    };

    request.onerror = function () {
      if (strict) {
        reject(request.error);
      } else {
        resolve(null);
      }
    };
  });
}

// Delete data from store by key
async function DB_DELETE(storeKey, dbName = "AppDB", storeName = "store") {
  const db = await DB_OPEN_INTERNAL(dbName, storeName);

  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);

    store.delete(storeKey);

    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function DB_CLEAR(dbName = "AppDB", storeName = "store") {
  const db = await DB_OPEN_INTERNAL(dbName, storeName);

  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);

    store.clear();

    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Click ripple for buttons and selectable pills (styled by .ripple in CSS)
document.addEventListener("pointerdown", function (event) {
  const target = event.target.closest("button, .opt-card, .role-switch__opt");
  if (
    !target ||
    target.disabled ||
    target.classList.contains("liveSearchClearBtn")
  ) {
    return;
  }
  const rect = target.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 2;
  const ripple = document.createElement("span");
  ripple.className = "ripple";
  ripple.style.width = `${size}px`;
  ripple.style.height = `${size}px`;
  ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
  ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
  target.appendChild(ripple);
  ripple.addEventListener("animationend", () => ripple.remove());
});

// Date fields: calendar tile on the left, a chip on the right saying what
// the date is ("Today", "Yesterday", "Thu · 3 days ago"); the whole field
// opens the picker.
const DATE_FIELD_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/></svg>';

function describeDateValue(value) {
  if (!value) return { text: "Pick a date", tone: "empty" };
  const [y, m, d] = value.split("-").map(Number);
  const picked = new Date(y, m - 1, d);
  if (isNaN(picked)) return { text: "", tone: "empty" };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((picked - today) / 86400000);
  const weekday = picked.toLocaleDateString("en-IN", { weekday: "short" });
  if (days === 0) return { text: "Today", tone: "today" };
  if (days === -1) return { text: "Yesterday", tone: "past" };
  if (days === 1) return { text: "Tomorrow", tone: "future" };
  return days < 0
    ? { text: `${weekday} · ${-days} days ago`, tone: "past" }
    : { text: `${weekday} · in ${days} days`, tone: "future" };
}

function updateDateFieldMeta(input) {
  const meta = input.parentElement?.querySelector(".date-field__meta");
  if (!meta) return;
  const info = describeDateValue(input.value);
  meta.textContent = info.text;
  meta.className = `date-field__meta is-${info.tone}`;
}

function enhanceDateInput(input) {
  if (input.dataset.enhanced) return;
  input.dataset.enhanced = "1";

  const wrap = document.createElement("div");
  wrap.className = "date-field";
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);

  const icon = document.createElement("span");
  icon.className = "date-field__icon";
  icon.innerHTML = DATE_FIELD_ICON;
  wrap.insertBefore(icon, input);

  const meta = document.createElement("span");
  meta.className = "date-field__meta";
  meta.setAttribute("aria-hidden", "true");
  wrap.appendChild(meta);

  ["input", "change", "blur"].forEach((type) =>
    input.addEventListener(type, () => updateDateFieldMeta(input)),
  );

  // the app also fills dates from code (e.g. yesterday for Daily Input):
  // keep the chip in sync with those writes too
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  );
  if (descriptor?.set) {
    Object.defineProperty(input, "value", {
      configurable: true,
      get() {
        return descriptor.get.call(this);
      },
      set(newValue) {
        descriptor.set.call(this, newValue);
        updateDateFieldMeta(this);
      },
    });
  }

  updateDateFieldMeta(input);
}

document.addEventListener("DOMContentLoaded", function () {
  document.querySelectorAll('input[type="date"]').forEach(enhanceDateInput);
});

function formatDuration(startTimestamp, endTimestamp) {
  // Calculate the difference in milliseconds
  const durationMs = endTimestamp - startTimestamp;

  // Convert milliseconds to hours and minutes
  const totalMinutes = Math.floor(durationMs / (1000 * 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  // Format the duration
  return `${hours} Hr ${minutes} Min`;
}

async function checkPassword(password) {
  const pass = password.toString().toLowerCase().trim();
  return new Promise((resolve, reject) => {
    fetch(CHECK_PASSWORD_API + pass)
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            `Network response was not ok. Status: ${response.status} - ${response.statusText}`,
          );
        }
        return response.json();
      })
      .then((data) => {
        resolve(data); // Resolve the promise with the data
      })
      .catch((error) => {
        reject(error); // Reject the promise with the error
      });
  });
}

function convertDateToFormat(inputDate) {
  const date = new Date(inputDate);

  const options = {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "short", // Short month name (e.g., Jan, Feb)
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true, // 12-hour format with AM/PM
  };

  return new Intl.DateTimeFormat("en-IN", options).format(date);
}

function convertDate(dateString) {
  // Parse the input date string using moment.js
  const date = moment(dateString, "DD-MM-YYYY HH:mm:ss");

  // Get the formatted date and time
  const formattedDate = date.format("DD MMM YYYY HH:mm A");

  return formattedDate;
}

function ShowPopup(id) {
  document.getElementById(id).style.display = "flex";
}

function HidePopup(id) {
  document.getElementById(id).style.display = "none";
}

function ClearTextBoxValue(id) {
  document.getElementById(id).value = "";
}

function ClearDropdownValue(id) {
  document.getElementById(id).selectedIndex = 0;
}

function ClearDivValue(id) {
  document.getElementById(id).textContent = "";
}

function IsLoading(status) {
  if (status) {
    document.getElementById("loadingSpinner").style.display = "flex";
  } else {
    document.getElementById("loadingSpinner").style.display = "none";
  }
}

function adjustTextAreaRows(textarea) {
  // Set the number of rows based on the scroll height to accommodate the text
  textarea.rows = 1; // Reset to 1 row to shrink when necessary
  const lineBreaks = (textarea.value.match(/\n/g) || []).length;
  const minRows = 1;
  textarea.rows = Math.max(minRows, lineBreaks + 1);
}

function disabledButtonState(containerId, buttonId) {
  const container = document.getElementById(containerId);
  const btnControl = container ? container.querySelector(`#${buttonId}`) : null;

  if (container && btnControl) {
    const contentEditableDiv = container.querySelector(
      '[contenteditable="true"]',
    );

    const requiredFields = container.querySelectorAll(
      "input[required], textarea[required], select[required]",
    );
    let allFilled = true;
    requiredFields.forEach((field) => {
      if (!field.value.trim()) {
        allFilled = false;
      }
      // Special validation for the mobile number field
      if (field.id === "mobileTxtBox") {
        const mobileRegex = /^\d{10}$/; // Using \d for digits
        const mobileIsValid = mobileRegex.test(field.value);
        if (!mobileIsValid) {
          allFilled = false; // Invalid mobile number
        }
      }
    });

    // Check contenteditable div
    if (contentEditableDiv && !contentEditableDiv.textContent.trim()) {
      allFilled = false;
    }
    btnControl.disabled = !allFilled;
  }
}

function resetFormByFormId(formId) {
  // Select the form element by its ID
  const form = document.getElementById(formId);

  // If the form exists, proceed to clear its elements
  if (form) {
    // Select all input, textarea, and select elements within the form
    const elements = form.querySelectorAll(
      "input, textarea, select, [contenteditable='true']",
    );

    // Loop through each element and clear its value
    elements.forEach((element) => {
      if (element.type === "checkbox" || element.type === "radio") {
        // For checkboxes and radio buttons, uncheck them
        element.checked = false;
      } else if (element.hasAttribute("contenteditable")) {
        // Clear the content of contenteditable div
        element.innerHTML = "";
      } else {
        // For other inputs and textareas, clear their values
        element.value = "";
      }
    });

    // Find the submit button within the specific form container
    const submitBtn = form.querySelector("#submitBtn");

    if (submitBtn) {
      // Update the disabled state of the submit button
      disabledButtonState(formId, submitBtn.id);
    }
  }
}

function generatePassword(name) {
  const specialChars = "@#$%";

  const firstTwoLetters = name.substring(0, 2).toLowerCase(); // 2 letters
  const special = specialChars.charAt(
    Math.floor(Math.random() * specialChars.length),
  ); // 1 special char
  const timePart = Date.now().toString().slice(-4); // Last 4 digits for high uniqueness

  // Total: 2 (letters) + 1 (symbol) + 4 (timestamp) = 7 characters
  const password = `${firstTwoLetters}${special}${timePart}`;

  return password;
}

function UpdateButtonLabel(id, label) {
  document.getElementById(id).textContent = label;
}

function formatDurationByDurationTime(durationMs) {
  try {
    const totalMinutes = Math.floor(durationMs / (1000 * 60));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours} hr ${minutes} min`;
  } catch (ex) {
    return "0 min";
  }
}

function convertTimeStampToDate(timestamp) {
  let savedDate = null;
  try {
    savedDate = new Date(Number(timestamp));
  } catch (ex) {
    console.log("Error - convertTimeStampToDate - ", ex);
  }

  return savedDate;
}

function GetControlValue(id, type = "input") {
  if (type.toString().toLowerCase() == "checkbox") {
    return document.getElementById(id)?.checked ?? "false";
  }
  return document.getElementById(id)?.value ?? "";
}

//#region Common Method
function timeToString(time) {
  let diffInHrs = time / 3600000;
  let hh = Math.floor(diffInHrs);

  let diffInMin = (diffInHrs - hh) * 60;
  let mm = Math.floor(diffInMin);

  let diffInSec = (diffInMin - mm) * 60;
  let ss = Math.floor(diffInSec);

  let diffInMs = (diffInSec - ss) * 1000;
  let ms = Math.floor(diffInMs);

  let formattedHH = hh.toString().padStart(2, "0");
  let formattedMM = mm.toString().padStart(2, "0");
  let formattedSS = ss.toString().padStart(2, "0");
  let formattedMS = ms.toString().padStart(3, "0").substring(0, 2); // Showing only 2 digits for milliseconds

  return `${formattedHH}:${formattedMM}:${formattedSS}.${formattedMS}`;
}

function timeToStringWithouMilliSecond(time) {
  let diffInHrs = time / 3600000;
  let hh = Math.floor(diffInHrs);

  let diffInMin = (diffInHrs - hh) * 60;
  let mm = Math.floor(diffInMin);

  let diffInSec = (diffInMin - mm) * 60;
  let ss = Math.floor(diffInSec);

  let formattedHH = hh.toString().padStart(2, "0");
  let formattedMM = mm.toString().padStart(2, "0");
  let formattedSS = ss.toString().padStart(2, "0");

  return `${formattedHH}:${formattedMM}:${formattedSS}`;
}

function formatTimeToDate(timestamp) {
  if (!timestamp) return "";

  const date = new Date(Number(timestamp)); // Convert timestamp to Date object

  // Extract date components
  const year = date.getFullYear();
  const month = date.getMonth() + 1; // Months are 0-based, so add 1
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();

  // Convert each component to a string
  const dayStr = day < 10 ? "0" + day : day;
  const monthStr = month < 10 ? "0" + month : month;
  const yearStr = year; // No change needed for year
  const hoursStr = hours < 10 ? "0" + hours : hours;
  const minutesStr = minutes < 10 ? "0" + minutes : minutes;
  const secondsStr = seconds < 10 ? "0" + seconds : seconds;

  // Format the date and time in "dd-mm-yyyy hh:mm:ss"
  return `${dayStr}-${monthStr}-${yearStr} ${hoursStr}:${minutesStr}:${secondsStr}`;
}

function formatTimeToAMPM(timestamp) {
  if (!timestamp) return "";

  const date = new Date(Number(timestamp)); // Convert timestamp to Date object

  // Formatting options for 12-hour clock with AM/PM in IST
  const options = {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true, // Use 12-hour clock format
    timeZone: "Asia/Kolkata", // Set the time zone to IST
  };

  return new Intl.DateTimeFormat("en-IN", options).format(date);
}
//#endregion common method

// Function to generate table rows based on server data
function fillDynamicTableRows(data, headerId, bodyId) {
  const tableHead = document.getElementById(headerId);
  const tableBody = document.getElementById(bodyId);

  // Clear any existing content
  tableHead.innerHTML = "";
  tableBody.innerHTML = "";

  // Check if data is not empty
  if (data.length === 0) return;

  // Generate the table header
  const headerRow = document.createElement("tr");
  // Use the keys from the first object as headers
  const headers = Object.keys(data[0]);
  headers.forEach((headerCell) => {
    const th = document.createElement("th");
    th.textContent = headerCell;
    headerRow.appendChild(th);
  });
  tableHead.appendChild(headerRow);

  // Generate the table rows
  data.forEach((row) => {
    const tr = document.createElement("tr");
    headers.forEach((headerCell) => {
      const td = document.createElement("td");
      td.textContent = row[headerCell];
      tr.appendChild(td);
    });
    tableBody.appendChild(tr);
  });
}

function fillDynamicTableRowsWithShareOption(data, headerId, bodyId, onShare) {
  const tableHead = document.getElementById(headerId);
  const tableBody = document.getElementById(bodyId);

  // Clear any existing content
  tableHead.innerHTML = "";
  tableBody.innerHTML = "";

  // Check if data is not empty
  if (data.length === 0) return;

  // Generate the table header
  const headerRow = document.createElement("tr");

  // Add Action Column First
  const actionTh = document.createElement("th");
  actionTh.textContent = "Action";
  headerRow.appendChild(actionTh);

  // Use the keys from the first object as headers
  const headers = Object.keys(data[0]);
  headers.forEach((headerCell) => {
    const th = document.createElement("th");
    th.textContent = headerCell;
    headerRow.appendChild(th);
  });
  tableHead.appendChild(headerRow);

  // Generate the table rows
  data.forEach((row) => {
    const tr = document.createElement("tr");

    // Add Action Column with WhatsApp Share Icon
    const actionTd = document.createElement("td");
    const shareImg = document.createElement("img");
    shareImg.src = "https://i.postimg.cc/kMkLtPt8/Whatsapp.png"; // WhatsApp Icon
    shareImg.style.cursor = "pointer";
    shareImg.style.width = "24px";
    shareImg.style.height = "24px";

    // On click, trigger the callback with selected row data
    shareImg.onclick = () => {
      if (typeof onShare === "function") {
        onShare(row);
      }
    };

    actionTd.appendChild(shareImg);
    tr.appendChild(actionTd);

    // Add other columns
    headers.forEach((headerCell) => {
      const td = document.createElement("td");
      td.textContent = row[headerCell];
      tr.appendChild(td);
    });

    tableBody.appendChild(tr);
  });
}

function ClearTextBoxValue(id) {
  document.getElementById(id).value = "";
}

function SHOW_SUCCESS_POPUP(message) {
  document.getElementById("successMessage").textContent = message;
  document.getElementById("successPopup").style.display = "flex";
}

// Function to show the error popup
function SHOW_ERROR_POPUP(message) {
  document.getElementById("errorMessage").textContent = message;
  document.getElementById("errorPopup").style.display = "flex";
}

function SHOW_INFO_POPUP(message) {
  document.getElementById("infoMessage").innerHTML = message;
  document.getElementById("infoPopup").style.display = "flex";
}

function CLOSE_INFO_POPUP(popupId) {
  document.getElementById(popupId).style.display = "none";
}

function SHOW_CONFIRMATION_POPUP(
  message,
  yesCallback,
  noCallback = CLOSE_CONFIRMATION_POPUP,
) {
  const popup = document.getElementById("confirmationPopup");
  const popupMessage = document.getElementById("confirmationMessage");
  const yesButton = document.getElementById("confirmationYesButton");
  const noButton = document.getElementById("confirmationNoButton");

  // Set the message dynamically
  popupMessage.textContent = message;

  // Assign event handlers dynamically
  yesButton.onclick = () => {
    yesCallback();
    CLOSE_CONFIRMATION_POPUP();
  };
  noButton.onclick = () => {
    noCallback();
  };

  // Show the popup
  popup.style.display = "flex";
}

function CLOSE_CONFIRMATION_POPUP() {
  document.getElementById("confirmationPopup").style.display = "none";
}

// Example YES and NO callbacks
function handleYes() {
  alert("You clicked YES");
}

function handleNo() {
  alert("You clicked NO");
}

function sortObjectByValue(data, columnName) {
  return data.sort((a, b) => {
    return Number(b[columnName]) - Number(a[columnName]);
  });
}

function exportTableToExcel(tableId, filename = "data.xlsx") {
  // Get the table
  let table = document.getElementById(tableId);

  // Check if table exists
  if (!table) {
    console.error(`Table with ID ${tableId} not found.`);
    return;
  }

  // Extract data from the table
  let data = [];
  let rows = table.querySelectorAll("tr");

  // Loop through each row and collect the cell data
  rows.forEach(function (row) {
    let rowData = [];
    row.querySelectorAll("th, td").forEach(function (cell) {
      // Convert number-like strings to numbers
      const cellValue = cell.innerText.trim();
      if (!isNaN(cellValue) && cellValue !== "") {
        rowData.push(parseFloat(cellValue)); // Store as number
      } else {
        rowData.push(cellValue); // Store as string
      }
    });
    data.push(rowData);
  });

  // Empty table (data not loaded yet): nothing to export
  if (!data.length || !data[0].length) {
    SHOW_INFO_POPUP("No data to download yet.");
    return;
  }

  // Create a worksheet and workbook
  let ws = XLSX.utils.aoa_to_sheet(data); // aoa_to_sheet converts 2D array to sheet
  let wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Data");

  // Set column widths for better display
  const colWidths = [];
  for (let i = 0; i < data[0].length; i++) {
    colWidths.push({
      wch: Math.max(...data.map((row) => (row[i] || "").toString().length)) + 2, // +2 for padding
    });
  }
  ws["!cols"] = colWidths;

  // Export the file
  XLSX.writeFile(wb, filename);
}

function daySuffix(day) {
  if (day >= 11 && day <= 13) return "th"; // Special case for 11th, 12th, and 13th
  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

async function API_HANDLER_AXIOS(
  request,
  showErrorPopup = true,
  includeFailureDetails = false,
) {
  const url = API_URL;

  try {
    IsLoading(true);

    const jsonReq = JSON.stringify(request);

    const response = await axios.post(url, jsonReq, {
      timeout: 30000,
    });

    console.log("API STATUS:", response.status);
    console.log("API DATA:", response.data);

    const data = response?.data;

    if (data?.status) {
      return data;
    }

    console.error("Unexpected API response:", data);

    if (showErrorPopup) {
      SHOW_ERROR_POPUP(
        "Something went wrong, please contact any NKD Servants.",
      );
    }

    return includeFailureDetails ? { ...(data || {}), apiError: false } : null;
  } catch (error) {
    console.error("API ERROR:", {
      message: error.message,
      code: error.code,
      status: error.response?.status,
      data: error.response?.data,
    });

    if (showErrorPopup) {
      SHOW_ERROR_POPUP(
        error.response?.status
          ? `API Error: ${error.response.status}`
          : error.message,
      );
    }

    return includeFailureDetails
      ? {
          status: false,
          apiError: true,
          httpStatus: error.response?.status ?? null,
        }
      : null;
  } finally {
    IsLoading(false);
  }
}

async function API_HANDLER_WITHOUT_LOADING_AXIOS(request) {
  try {
    const url = API_URL;

    const jsonReq = JSON.stringify(request);
    const response = await axios.post(url, jsonReq);
    const data = response?.data;

    if (data?.status) {
      return data; // Resolve the data to be used by the caller
    } else {
      console.log("Error - ", data);
      SHOW_ERROR_POPUP(
        "Something went wrong, please contact any NKD Servants.",
      );
    }
  } catch (error) {
    console.log(error);
    SHOW_ERROR_POPUP(error.message);
  }
}

async function API_HANDLER(request) {
  try {
    const url = API_URL;
    IsLoading(true); // Start loading

    const fetchOptions = {
      method: "POST",
      //headers: { "Content-Type": "application/json" },
      headers: {
        "Content-Type": "text/plain;charset=utf-8", // Specify content type
      },
      body: JSON.stringify(request),
      redirect: "follow",
    };

    const response = await fetch(url, fetchOptions);
    const data = await response.json();

    IsLoading(false); // Stop loading

    if (data?.status) {
      return data; // Resolve the data to be used by the caller
    } else {
      console.log("Error - ", data);
      SHOW_ERROR_POPUP(
        "Something went wrong, please contact any NKD Servants.",
      );
    }
  } catch (error) {
    IsLoading(false); // Stop loading on error
    console.log(error);
    SHOW_ERROR_POPUP(error.message);
  } finally {
    IsLoading(false); // Stop loading regardless of success or error
  }
}

async function API_HANDLER_WITH_APPLICATION_JSON_TYPE(request) {
  try {
    const url = API_URL;
    IsLoading(true); // Start loading

    const fetchOptions = {
      redirect: "follow",
      method: "POST",
      //headers: { "Content-Type": "application/json" },
      headers: {
        "Content-Type": "text/plain;charset=utf-8", // Specify content type
      },
      body: JSON.stringify(request),
    };

    const response = await fetch(url, fetchOptions);
    const data = await response.json();

    IsLoading(false); // Stop loading

    if (data?.status) {
      return data; // Resolve the data to be used by the caller
    } else {
      console.log("Error - ", data);
      SHOW_ERROR_POPUP(
        "Something went wrong, please contact any NKD Servants.",
      );
    }
  } catch (error) {
    IsLoading(false); // Stop loading on error
    console.log(error);
    SHOW_ERROR_POPUP(error.message);
  } finally {
    IsLoading(false); // Stop loading regardless of success or error
  }
}

async function API_HANDLER_WITHOUT_LOADING(request) {
  try {
    const url = API_URL;

    const fetchOptions = {
      method: "POST",
      //headers: { "Content-Type": "application/json" },
      headers: {
        "Content-Type": "text/plain;charset=utf-8", // Specify content type
      },
      body: JSON.stringify(request),
      redirect: "follow",
    };

    const response = await fetch(url, fetchOptions);
    const data = await response.json();

    if (data?.status) {
      return data; // Resolve the data to be used by the caller
    } else {
      console.log("Error - ", data);
      SHOW_ERROR_POPUP(
        "Something went wrong, please contact any NKD Servants.",
      );
    }
  } catch (error) {
    console.log(error);
    SHOW_ERROR_POPUP(error.message);
  }
}

async function API_HANDLER_GET(request) {
  try {
    const url = API_URL;

    IsLoading(true); // Start loading

    const queryString = new URLSearchParams(request).toString();
    const fullUrl = `${url}?${queryString}`;
    const response = await fetch(fullUrl);
    const data = await response.json();
    IsLoading(false);

    if (data?.status) {
      return data; // Resolve the data to be used by the caller
    } else {
      console.log("Error - ", data);
      SHOW_ERROR_POPUP(
        "Something went wrong, please contact any NKD Servants.",
      );
    }
  } catch (error) {
    IsLoading(false); // Stop loading on error
    console.log(error);
    SHOW_ERROR_POPUP(error.message);
  } finally {
    IsLoading(false); // Stop loading regardless of success or error
  }
}

function SHOW_SPECIFIC_DIV(divId) {
  // Select all divs with class 'popup'
  const allPopups = document.querySelectorAll(".popup");

  // Hide all popups by setting display to 'none'
  allPopups.forEach((popup) => {
    popup.style.display = "none";
  });

  // The login screen hides the app header; the header actions follow the screen
  document.body.classList.toggle("is-login", divId === "mainContainer");
  document.body.dataset.screen = divId;
  hideAllNavs();
  syncHeaderMenuLabel();
  restoreDockedNav();

  // Show the specific div with the provided divId
  const targetDiv = document.getElementById(divId);
  if (targetDiv) {
    targetDiv.style.display = "flex"; // Adjust display style as per need
  } else {
    console.error(`Div with id '${divId}' not found.`);
  }
}

function SHOW_SPECIFIC_DIV_WITH_BLOCK(divId) {
  // Select all divs with class 'popup'
  const allPopups = document.querySelectorAll(".popup");

  // Hide all popups by setting display to 'none'
  allPopups.forEach((popup) => {
    popup.style.display = "none";
  });

  // The login screen hides the app header; the header actions follow the screen
  document.body.classList.toggle("is-login", divId === "mainContainer");
  document.body.dataset.screen = divId;
  hideAllNavs();
  syncHeaderMenuLabel();
  restoreDockedNav();

  // Show the specific div with the provided divId
  const targetDiv = document.getElementById(divId);
  if (targetDiv) {
    targetDiv.style.display = "block"; // Adjust display style as per need
  } else {
    console.error(`Div with id '${divId}' not found.`);
  }
}

function initializedLiveSearchControlWithFullData(
  inputCtrlId,
  clearBtnCtrlId,
  ulListId,
  responseArray,
  fullDataArray, // added this
) {
  const inputCtrl = document.getElementById(inputCtrlId);
  const ulList = document.getElementById(ulListId);

  ulList.innerHTML = "";
  responseArray?.forEach((label, index) => {
    const li = document.createElement("li");
    li.textContent = label;
    li.onclick = () => {
      inputCtrl.value = label;
      ulList.style.display = "none";
      callSetupLiveSearchClearableInput(inputCtrlId, clearBtnCtrlId);
    };
    ulList.appendChild(li);
  });
}

function showNavBarSection(event, sectionId, containerId, navbarId) {
  event.preventDefault(); // Prevent default link behavior

  // Hide all sections within the specified container
  const sections = document.querySelectorAll(`#${containerId} .section`);
  sections.forEach((section) => (section.style.display = "none"));

  // Show the selected section
  const selectedSection = document.getElementById(sectionId);
  if (selectedSection) {
    selectedSection.style.display = "block";
  }

  // Remove 'active' class from all links within the specified navbar
  const links = document.querySelectorAll(`#${navbarId} a`);
  links.forEach((link) => link.classList.remove("active"));

  // Add 'active' class to the clicked link
  event.target.classList.add("active");
}

function oldShowChildSection(event, childSectionId, containerId) {
  event.preventDefault();

  // Get all child sections inside the parent (adminLibrary)
  let childSections = document.querySelectorAll(
    `#${containerId} .child-section`,
  );
  childSections.forEach((section) => {
    section.style.display = "none"; // Hide all child sections
  });

  // Show the selected child section
  let activeChildSection = document.getElementById(childSectionId);
  if (activeChildSection) {
    activeChildSection.style.display = "block";
  }

  // Update active class on child navbar links
  let childNavLinks = document.querySelectorAll(
    `#${containerId} .child-navbar a`,
  );
  childNavLinks.forEach((link) => link.classList.remove("active"));

  event.target.classList.add("active");
}

function showChildSection(event, childId) {
  event.preventDefault();

  // Hide all child sections
  let childSections = document.querySelectorAll("#adminLibrary .child-section");
  childSections.forEach((section) => (section.style.display = "none"));

  // Show selected child section
  document.getElementById(childId).style.display = "block";

  const links = document.querySelectorAll(`#${"libNavBar"} a`);
  links.forEach((link) => link.classList.remove("active"));

  event.target.classList.add("active");
}

function editTableRow(button) {
  const row = button.parentElement.parentElement;
  const cells = row.querySelectorAll("td");

  // If button text is "Edit", convert cells into input fields
  if (button.textContent === "Edit") {
    for (let i = 0; i < cells.length - 1; i++) {
      const currentValue = cells[i].textContent;
      cells[i].innerHTML = `<input type="text" value="${currentValue}" />`;
    }
    button.textContent = "Save";
  }
  // If button text is "Save", update the cells with new values
  else if (button.textContent === "Save") {
    for (let i = 0; i < cells.length - 1; i++) {
      const inputField = cells[i].querySelector("input");
      cells[i].textContent = inputField.value;
    }
    button.textContent = "Edit";
  }
}

function restrictToNumberWithDecimal(input) {
  const invalidCharacters = input.value.match(/[^0-9.]/g); // Find invalid characters

  if (invalidCharacters) {
    SHOW_ERROR_POPUP(`Invalid input: ${invalidCharacters.join("")}`); // Show alert with invalid characters
  }

  // Remove all characters that are not digits or a single decimal point
  input.value = input.value.replace(/[^0-9.]/g, "");

  // Ensure only one decimal point is allowed
  if ((input.value.match(/\./g) || []).length > 1) {
    input.value = input.value.slice(0, -1); // Remove the extra decimal point
  }
}

function restrictToNumberWithDecimalAndNegative(input) {
  const invalidCharacters = input.value.match(/[^0-9.-]/g); // Allow digits, a decimal, and a minus sign

  if (invalidCharacters) {
    SHOW_ERROR_POPUP(`Invalid input: ${invalidCharacters.join("")}`); // Show alert with invalid characters
  }

  // Remove all characters that are not digits, a single decimal point, or a leading minus sign
  input.value = input.value.replace(/[^0-9.-]/g, "");

  // Ensure only one decimal point is allowed
  let parts = input.value.split(".");
  if (parts.length > 2) {
    input.value = parts[0] + "." + parts.slice(1).join("").replace(/\./g, ""); // Keep only the first decimal point
  }

  // Ensure only one leading minus sign is allowed
  if (input.value.includes("-")) {
    input.value = "-" + input.value.replace(/-/g, ""); // Keep minus sign only at the start
  }
}

function setupKeyPressHandler(
  containerId,
  buttonId,
  validKeys,
  modifiers = {},
) {
  document.addEventListener("keydown", function (event) {
    const key = event.key === " " ? "Space" : event.key;

    // Check if the container is visible
    const container = document.getElementById(containerId);
    if (container && container.style.display !== "none") {
      // Check if the pressed key is in the list of valid keys
      if (validKeys.includes(key)) {
        // Check for modifier keys (Ctrl, Shift, Alt)
        const isCtrlPressed = event.ctrlKey;
        const isShiftPressed = event.shiftKey;
        const isAltPressed = event.altKey;

        // If modifiers are required, ensure they are pressed
        const ctrlRequired = modifiers.ctrl === true;
        const shiftRequired = modifiers.shift === true;
        const altRequired = modifiers.alt === true;

        // Check if the modifiers are correctly pressed
        const isModifierValid =
          (ctrlRequired === false || isCtrlPressed) &&
          (shiftRequired === false || isShiftPressed) &&
          (altRequired === false || isAltPressed);

        // Trigger action only if modifiers match
        if (isModifierValid) {
          event.preventDefault(); // Prevent default behavior for the key
          const button = document.getElementById(buttonId);
          if (button && button.style.display !== "none") {
            button.click(); // Trigger the button click
          }
        }
      }
    }
  });
}

function SHOW_CONFIRMATION_GRID_POPUP(
  gridData,
  columnNames, // Array of objects containing both display name and actual name [ { displayName: "Item", actualName: "Item" },]
  yesCallback,
  yesLabel = "Yes",
  noLabel = "No",
  statusText = "",
  noCallback = CLOSE_CONFIRMATION_GRID_POPUP,
) {
  const popup = document.getElementById("confirmationGridPopup");
  const gridContainer = document.getElementById("confirmationGridContainer");
  const yesButton = document.getElementById("confirmationGridYesButton");
  const noButton = document.getElementById("confirmationGridNoButton");
  const statusTextElement = document.getElementById(
    "confirmationGridStatusText",
  );

  // Set custom button labels
  yesButton.textContent = yesLabel;
  noButton.textContent = noLabel;

  // Clear any existing content in the grid container
  gridContainer.innerHTML = "";
  statusTextElement.textContent = statusText;

  // Head: title, "n items · customer", and the amount from statusText
  // (e.g. "Summary - ₹198.00") as a big total chip
  const amountMatch = String(statusText).match(/₹\s*[\d,]+(?:\.\d+)?/);
  const amountText = amountMatch ? amountMatch[0].replace(/\s+/g, "") : "";
  const customer =
    document.getElementById("adminCustName")?.value.trim() || "";
  const count = gridData.length;
  document.getElementById("confirmationGridTitle").textContent = amountText
    ? "Review bill"
    : statusText || "Review";
  document.getElementById("confirmationGridSub").textContent = [
    `${count} ${count === 1 ? "item" : "items"}`,
    customer,
  ]
    .filter(Boolean)
    .join(" · ");
  const totalChip = document.getElementById("confirmationGridTotal");
  totalChip.textContent = amountText;
  totalChip.style.display = amountText ? "" : "none";

  // Create the table element and headers dynamically (plain text cells:
  // downloadBillAsPDF() reads them back)
  const table = document.createElement("table");

  const thead = document.createElement("thead");
  thead.id = "confirmationGridTHead";
  const headerRow = document.createElement("tr");

  // Add table headers dynamically from columnNames array
  columnNames.forEach((column, index) => {
    const th = document.createElement("th");
    th.textContent = column.displayName; // Use displayName for the header
    if (index > 0) th.className = "num";
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  tbody.id = "confirmationGridTBody";

  // Populate table rows dynamically from gridData
  gridData.forEach((item, rowIndex) => {
    const row = document.createElement("tr");
    row.style.animationDelay = `${Math.min(rowIndex, 10) * 40}ms`;

    // Add each data field into a new table cell (td)
    columnNames.forEach((column, index) => {
      const td = document.createElement("td");
      td.textContent = item[column.actualName] ? item[column.actualName] : ""; // Use actualName to access the data
      if (index > 0) td.className = "num";
      row.appendChild(td);
    });

    tbody.appendChild(row);
  });
  table.appendChild(tbody);

  // Total row in <tfoot> (not part of the PDF rows)
  if (amountText) {
    const tfoot = document.createElement("tfoot");
    const footRow = document.createElement("tr");
    const labelCell = document.createElement("td");
    labelCell.textContent = "Total";
    labelCell.colSpan = Math.max(columnNames.length - 1, 1);
    const amountCell = document.createElement("td");
    amountCell.className = "num";
    amountCell.textContent = amountText;
    footRow.append(labelCell, amountCell);
    tfoot.appendChild(footRow);
    table.appendChild(tfoot);
  }

  // Append the table to the grid container
  gridContainer.appendChild(table);

  // Assign event handlers dynamically
  yesButton.onclick = () => {
    yesCallback();
    CLOSE_CONFIRMATION_GRID_POPUP();
  };
  noButton.onclick = () => {
    noCallback();
  };

  // Show the popup
  popup.style.display = "flex";
}

function CLOSE_CONFIRMATION_GRID_POPUP() {
  document.getElementById("confirmationGridPopup").style.display = "none";
}

function PARSE_STRING_TO_DATE_FORMAT(stringDate, desireFormat = "DD-MMM-YYYY") {
  const parsedDate = moment(
    stringDate,
    ["YYYY-MM-DD", "DD/MM/YYYY", "MM-DD-YYYY", "DD-MMM-YYYY", "D-MMM-YYYY"],
    true,
  );

  if (parsedDate.isValid()) {
    const formattedDate = parsedDate.format(desireFormat);
    return formattedDate;
  } else {
    console.error("Invalid date format:", stringDate);
    return null;
  }
}

async function IS_ONLINE(showErrorPopup = true) {
  try {
    IsLoading(true); // Start loading indicator

    const response = await fetch("https://www.cloudflare.com/cdn-cgi/trace", {
      cache: "no-store",
    });

    IsLoading(false); // Stop loading indicator
    return response.ok;
  } catch (error) {
    IsLoading(false);
    if (showErrorPopup) {
      SHOW_ERROR_POPUP(
        "Please check your internet connection, it is not working.",
      );
    }
    return false;
  }
}

function formatNumber(value) {
  if (!isNaN(value) && value !== null && value !== "") {
    const num = parseFloat(value);
    return Number.isInteger(num) ? num : parseFloat(num.toFixed(2));
  }

  return null;
}

async function CALL_API(
  apiType,
  data,
  showErrorPopup = true,
  includeFailureDetails = false,
) {
  const onlineRes = await IS_ONLINE(showErrorPopup);
  if (onlineRes) {
    const request = {
      apiType: apiType,
      inputData: data,
    };
    try {
      const response = await API_HANDLER_AXIOS(
        request,
        showErrorPopup,
        includeFailureDetails,
      );
      if (response) {
        return response;
        //
      } else {
        if (showErrorPopup) SHOW_ERROR_POPUP("Something Went Wrong");
      }
    } catch (ex) {
      if (showErrorPopup) SHOW_ERROR_POPUP("Error :- " + ex);
    }
  }
}

async function CALL_API_WITHOUT_LOADING(apiType, data) {
  const request = {
    apiType: apiType,
    inputData: data,
  };
  try {
    const response = await API_HANDLER_WITHOUT_LOADING_AXIOS(request);
    if (response) {
      return response;
      //
    } else {
      SHOW_ERROR_POPUP("Something Went Wrong");
    }
  } catch (ex) {
    SHOW_ERROR_POPUP("Error :- " + ex);
  }
}

async function CALL_API_WITH_CACHE(
  apiType,
  inputData = {},
  cacheHours = null,
  forceRefresh = false,
  cacheStore = INDEX_DB,
  showErrorPopup = true,
) {
  const { dbName, storeName } = cacheStore;
  let cachedResponse = null;
  try {
    cachedResponse = await DB_GET(
      apiType,
      dbName,
      storeName,
      true,
    );
  } catch (error) {
    console.error(`Failed to read cached API response for ${apiType}.`, error);
  }

  if (cachedResponse && !forceRefresh) {
    console.log(`Cache Hit : ${apiType}`);
    return cachedResponse;
  }

  console.log(`Cache Miss : ${apiType}`);

  const response = await CALL_API(apiType, inputData, showErrorPopup);
  if (response?.status) {
    try {
      await DB_SET(apiType, response, dbName, storeName, cacheHours);
    } catch (error) {
      console.error(`Failed to cache API response for ${apiType}.`, error);
      if (showErrorPopup) {
        SHOW_ERROR_POPUP(
          "The request succeeded, but its response could not be cached.",
        );
      }
    }
    return response;
  }

  return cachedResponse || response;
}

let currentCloudflareWriteRequestId = null;

function GENERATE_IDEMPOTENCY_KEY() {}

async function CALL_API_PFCEF(apiType, data, timeout = 50000, showLoading = true) {
  const onlineRes = await IS_ONLINE();

  if (!onlineRes) {
    return null;
  }

  const request = {
    apiType,
    inputData: data,
    appName: APP_NAME,
  };

  const apiName = apiType.toLowerCase();
  const url = `${BASE_URL_CLOUD_FLARE}${apiName}`;

  try {
    if (showLoading) {
      IsLoading(true);
    }

    const response = await axios.post(url, request, {
      timeout,
      headers: {
        "Content-Type": "application/json",
      },
    });

    console.log("API STATUS:", response.status);
    console.log("API DATA:", response.data);

    const result = response?.data;

    if (result?.status) {
      return result;
    }

    console.error("Unexpected API response:", result);

    SHOW_ERROR_POPUP("Something went wrong, please contact any NKD Servants.");

    return null;
  } catch (error) {
    console.error("API ERROR:", {
      message: error.message,
      code: error.code,
      status: error.response?.status,
      data: error.response?.data,
    });

    SHOW_ERROR_POPUP(
      error.response?.status
        ? `API Error: ${error.response.status}`
        : error.message,
    );

    return null;
  } finally {
    if (showLoading) {
      IsLoading(false);
    }
  }
}

async function CALL_API_PFCEF_WITHOUT_LOADING(apiType, data, timeout = 50000) {
  return CALL_API_PFCEF(apiType, data, timeout, false);
}

async function CALL_API_PFCEF_WITH_CACHE(
  apiType,
  inputData = {},
  cacheHours = null,
  forceRefresh = false,
) {
  if (!forceRefresh) {
    const cachedResponse = await DB_GET(
      apiType,
      INDEX_DB.dbName,
      INDEX_DB.storeName,
    );

    if (cachedResponse) {
      console.log(`Cache Hit : ${apiType}`);
      return cachedResponse;
    }
  }

  console.log(`Cache Miss : ${apiType}`);

  const response = await CALL_API_PFCEF(apiType, inputData);

  if (response) {
    await DB_SET(
      apiType,
      response,
      INDEX_DB.dbName,
      INDEX_DB.storeName,
      cacheHours,
    );
  }

  return response;
}

async function CALL_API_WRITE_CLOUDFLARE(
  apiType,
  inputData = {},
  timeout = 50000,
) {
  if (!currentCloudflareWriteRequestId) {
    currentCloudflareWriteRequestId = GENERATE_IDEMPOTENCY_KEY();
  }

  const writeData = {
    ...inputData,
    idempotencyKey: currentCloudflareWriteRequestId,
  };

  const response = await CALL_API_PFCEF(apiType, writeData, timeout);

  // Clear the key only after confirmed success.
  if (response?.status === true || response?.status === "success") {
    currentCloudflareWriteRequestId = null;
  }

  return response;
}

// Side menu: on desktop it docks and pushes the page right (and stays open
// while you move between screens); on tablets / phones it slides in over a
// backdrop and pushes the page aside.
const NAV_OPEN_KEY = "nkdNavOpen";

function isNavDocked() {
  return window.matchMedia("(min-width: 1025px)").matches;
}

// The menu that belongs to whichever screen is showing
function getCurrentLeftNavId() {
  return document.body.dataset.screen === "userHomeContainer"
    ? "leftSideNavUser"
    : "leftSideNavAdmin";
}

function isMenuScreen() {
  const screen = document.body.dataset.screen;
  return screen === "adminHomeContainer" || screen === "userHomeContainer";
}

// The header shows the name of the open screen (kept on the nav)
function syncHeaderMenuLabel() {
  const nav = document.getElementById(getCurrentLeftNavId());
  const label = document.getElementById("headerMenuLabel");
  if (nav && label) label.textContent = nav.dataset.current || "Menu";
}

function setNavCurrent(nav, menuLabel) {
  nav.dataset.current = menuLabel.trim();
  syncHeaderMenuLabel();
}

function setMenuButtonState(isOpen) {
  const button = document.getElementById("headerMenuBtn");
  if (!button) return;
  button.classList.toggle("is-open", isOpen);
  button.setAttribute("aria-expanded", String(isOpen));
  button.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
}

function rememberNavOpen(isOpen) {
  try {
    localStorage.setItem(NAV_OPEN_KEY, isOpen ? "1" : "0");
  } catch (e) {
    // storage can be unavailable (private mode); the menu still works
  }
}

function wasNavOpen() {
  try {
    return localStorage.getItem(NAV_OPEN_KEY) === "1";
  } catch (e) {
    return false;
  }
}

function openLeftNavBar(leftSideNavId) {
  const nav = document.getElementById(leftSideNavId);
  if (!nav) return;
  hideAllNavs();
  nav.classList.add("is-open");
  nav.setAttribute("aria-hidden", "false");
  document.body.classList.add("has-drawer");
  setMenuButtonState(true);
}

function closeLeftNavBar(leftSideNavId, menuLabel) {
  const nav = document.getElementById(leftSideNavId);
  if (!nav) return;
  if (menuLabel) setNavCurrent(nav, menuLabel);
  nav.classList.remove("is-open");
  nav.setAttribute("aria-hidden", "true");
  if (!document.querySelector(".leftSideNav.is-open")) {
    document.body.classList.remove("has-drawer");
    setMenuButtonState(false);
  }
}

function hideAllNavs() {
  document.querySelectorAll(".leftSideNav.is-open").forEach((nav) => {
    nav.classList.remove("is-open");
    nav.setAttribute("aria-hidden", "true");
  });
  document.body.classList.remove("has-drawer");
  setMenuButtonState(false);
}

// Hamburger
function toggleAppMenu() {
  const nav = document.getElementById(getCurrentLeftNavId());
  if (!nav) return;
  const willOpen = !nav.classList.contains("is-open");
  if (willOpen) {
    openLeftNavBar(nav.id);
  } else {
    closeLeftNavBar(nav.id);
  }
  rememberNavOpen(willOpen);
}

// Close button, backdrop and Esc
function closeAppMenu() {
  hideAllNavs();
  rememberNavOpen(false);
}

// After a screen switch: re-open the docked menu if it was left open
function restoreDockedNav() {
  if (isMenuScreen() && isNavDocked() && wasNavOpen()) {
    openLeftNavBar(getCurrentLeftNavId());
  }
}

document.addEventListener("keydown", function (event) {
  if (event.key === "Escape" && document.body.classList.contains("has-drawer")) {
    closeAppMenu();
  }
});

function showLeftNavBarItemContainer(
  formId,
  leftSideNavId,
  leftSideNavItemContainerId,
  menuLabel,
  callBack,
) {
  document
    .querySelectorAll(`.${leftSideNavItemContainerId}`)
    .forEach((form) => {
      form.style.display = "none";
    });

  document.getElementById(formId).style.display = "block";
  document
    .querySelectorAll(`#${leftSideNavId} [data-form]`)
    .forEach((link) => {
      link.classList.toggle("is-active", link.dataset.form === formId);
    });
  if (isNavDocked()) {
    const nav = document.getElementById(leftSideNavId);
    if (nav && menuLabel) setNavCurrent(nav, menuLabel);
  } else {
    closeLeftNavBar(leftSideNavId, menuLabel);
  }

  if (typeof callBack === "function") {
    callBack(formId);
  }
}

function toggleLeftNavBarSubMenu(submenuId) {
  let leftSideNavSubMenu = document.getElementById(submenuId);
  let parentLink = document.querySelector(`a[href="#${submenuId}"]`);

  if (leftSideNavSubMenu.style.display === "block") {
    leftSideNavSubMenu.style.display = "none";
    parentLink.innerHTML = parentLink.innerHTML.replace("▲", "▼");
  } else {
    leftSideNavSubMenu.style.display = "block";
    parentLink.innerHTML = parentLink.innerHTML.replace("▼", "▲");
  }
}

function getFormattedDateForDownload() {
  const today = new Date();
  const day = today.getDate();
  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const month = monthNames[today.getMonth()];
  return `${day}${daySuffix(day)}${month}`;
}

function ConvertDateToSpecificFormat(
  dateString,
  format = "DD MMM YYYY HH:mm A",
) {
  // Define possible input formats
  const possibleFormats = [
    "DD-MMM-YYYY h:mm A", // e.g., "24-Feb-2025 4:23 PM"
    "DD/MM/YYYY HH:mm:ss", // e.g., "24/02/2025 16:23:45"
    "YYYY-MM-DD HH:mm:ss", // e.g., "2025-02-24 16:23:00"
    "MM-DD-YYYY h:mm A", // e.g., "02-24-2025 4:23 PM"
    "YYYY/MM/DD HH:mm A", // e.g., "2025/02/24 04:23 PM"
    "DD MMM YYYY HH:mm A", // e.g., "24 Feb 2025 16:23 PM"
  ];

  // Try parsing the date using multiple formats
  const date = moment(dateString, possibleFormats, true);

  // Check if parsing was successful
  if (!date.isValid()) {
    console.error("Invalid date:", dateString);
    return "Invalid Date";
  }

  return date.format(format);
}

function populateListViewForObjectOfArray(containerId, data, onProceed) {
  const listContainer = document.getElementById(containerId);
  if (!listContainer) {
    console.error(`Container with id "${containerId}" not found.`);
    return;
  }

  listContainer.innerHTML = ""; // clear old content if any

  for (const billKey in data) {
    const billItems = data[billKey];

    const billCard = document.createElement("div");
    billCard.className = "uo-bill-card";

    const header = document.createElement("div");
    header.className = "uo-bill-header";
    header.textContent = billKey;

    const itemContainer = document.createElement("div");
    itemContainer.className = "uo-bill-items";
    itemContainer.style.display = "none";

    const box = document.createElement("div");
    box.className = "uo-items-box";

    billItems.forEach((item) => {
      const row = document.createElement("div");
      row.className = "uo-item-row";

      const product = document.createElement("div");
      product.className = "uo-product-name";
      product.textContent = `${item.Key} - ${item["Batch/Date of Manufacture"]}`;

      const qty = document.createElement("div");
      qty.className = "uo-qty";
      qty.textContent = item.Qty;

      row.appendChild(product);
      row.appendChild(qty);
      box.appendChild(row);
    });

    const proceedButton = document.createElement("button");
    proceedButton.className = "uo-proceed-btn";
    proceedButton.textContent = "Proceed";

    proceedButton.addEventListener("click", () => {
      if (typeof onProceed === "function") {
        onProceed(billKey, billItems);
      }
      billCard.style.display = "none";
    });

    itemContainer.appendChild(box);
    itemContainer.appendChild(proceedButton);
    billCard.appendChild(header);
    billCard.appendChild(itemContainer);
    listContainer.appendChild(billCard);

    header.addEventListener("click", () => {
      const currentDisplay = window.getComputedStyle(itemContainer).display;
      itemContainer.style.display =
        currentDisplay === "none" ? "block" : "none";
    });
  }
}

function reorderObject(obj, desiredOrderArray) {
  const ordered = {};
  desiredOrderArray.forEach((key) => {
    if (obj.hasOwnProperty(key)) {
      ordered[key] = obj[key];
    }
  });
  return ordered;
}

const stockDataResonse = [
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Krishna In Vrindavan Coloring",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Naughty Krishna Coloring Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Cute Krishna Coloring Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Bhakt Vatsal krishna Coloring",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Krishna Lila Coloring Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Natkhat Gopal Coloring Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "85",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Radha Krishna Family Coloring",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "85",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Dashavatar Coloring Story Boo",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490210",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Udupi Krishna Coloring CUM Story B",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "85",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "He Lives Forever Coloring Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Naughty Damodar Coloring Cum Story",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Krishna-the Darling of Vrinda",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "18-Oct-2025 9:09 PM",
    Item: "Kids_Govind Krishna Coloring CSM",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "85",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_The Wonderful Adventures Of H",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490210",
    "GST %": "0",
  },
  {
    DateTime: "18-Oct-2025 9:09 PM",
    Item: "Kids_Advent of the Srimad Bhagavat",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Giridhari Dauji Coloring Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Gopal Krishna Coloring Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "85",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Krishna Multi Activity Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "105",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 3:02 PM",
    Item: "Kids_Gopal Multi Activity Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "105",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "09-Oct-2025 7:32 PM",
    Item: "Kids_Learning the English Alphabet",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "149",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Vraj Lila Mystic Pencil Book",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "85",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 1:17 PM",
    Item: "Salt tata",
    "Batch/Date of Manufacture": "2/14/2025",
    Natures: "14",
    Wgt: "Food Item",
    Price: "30",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "250100",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pepsodent frighter",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "11",
    Wgt: "Non Food Item",
    Price: "20",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector +",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector 3",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "110",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Adi Lila Part-1",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Adi Lila Part-2",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Antya Lila Part-1",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Antya Lila Part-2",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Madhya Lila Part-1",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Madhya Lila Part-2",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Madhya Lila Part-3",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Madhya Lila Part-4",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CC Madhya Lila Part-5",
    "Batch/Date of Manufacture": "2/15/2025",
    Natures: "1",
    Wgt: "",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490199",
    "GST %": "0",
  },
  {
    DateTime: "18-Oct-2025 4:47 PM",
    Item: "Gillette Mach 3 Sensitive 2N cartiage",
    "Batch/Date of Manufacture": "2/17/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "370",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector 3 Fast Save 4N cartiage",
    "Batch/Date of Manufacture": "2/17/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "130",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector Plus 2N cartiage",
    "Batch/Date of Manufacture": "2/17/2025",
    Natures: "6",
    Wgt: "Non Food Item",
    Price: "70",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector 3",
    "Batch/Date of Manufacture": "2/17/2025",
    Natures: "2",
    Wgt: "",
    Price: "110",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector +",
    "Batch/Date of Manufacture": "2/17/2025",
    Natures: "1",
    Wgt: "",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette o' Clock Super",
    "Batch/Date of Manufacture": "2/17/2025",
    Natures: "7",
    Wgt: "",
    Price: "75",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector Plus 6N cartiage 180",
    "Batch/Date of Manufacture": "2/18/2025",
    Natures: "3",
    Wgt: "",
    Price: "180",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette vector Plus 4N cartiage 130",
    "Batch/Date of Manufacture": "2/18/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "130",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette Shave Brush M65",
    "Batch/Date of Manufacture": "2/19/2025",
    Natures: "22",
    Wgt: "",
    Price: "65",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pepsodent Complete Expert M130",
    "Batch/Date of Manufacture": "2/19/2025",
    Natures: "8",
    Wgt: "Non Food Item",
    Price: "130",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pepsodent Soft M110",
    "Batch/Date of Manufacture": "2/19/2025",
    Natures: "2",
    Wgt: "",
    Price: "110",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "29-Oct-2025 4:42 PM",
    Item: "Oral B charcoal M180",
    "Batch/Date of Manufacture": "2/19/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "180",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "26-Oct-2025 7:46 PM",
    Item: "Oral B Ultratin M150",
    "Batch/Date of Manufacture": "2/19/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "150",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sunslik Thick & Long 180ml M199",
    "Batch/Date of Manufacture": "2/22/2025",
    Natures: "1",
    Wgt: "",
    Price: "199",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Clinic Plus Health Shampoo 175ml M126",
    "Batch/Date of Manufacture": "2/22/2025",
    Natures: "1",
    Wgt: "",
    Price: "126",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Head & Shoulders Anti-Dandruff 7in1 340ml M525",
    "Batch/Date of Manufacture": "2/22/2025",
    Natures: "2",
    Wgt: "",
    Price: "525",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Indulekha Bringha Shampoo 340Ml M486",
    "Batch/Date of Manufacture": "2/22/2025",
    Natures: "1",
    Wgt: "",
    Price: "486",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Vicks VapoRup 105Ml M340",
    "Batch/Date of Manufacture": "2/22/2025",
    Natures: "2",
    Wgt: "",
    Price: "340",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "300490",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Iodex Body Expert 40G M180",
    "Batch/Date of Manufacture": "2/22/2025",
    Natures: "2",
    Wgt: "",
    Price: "180",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "300490",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Odonil Air freshener Lavender pack of 2N 99M",
    "Batch/Date of Manufacture": "2/24/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330741",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Odonil Air freshener Jasmine pack of 2N 99M",
    "Batch/Date of Manufacture": "2/24/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330741",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Navratna Oil 300ml m205",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "205",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dove Cream Bar Soap 3N 249M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "249",
    ExpiryDays: "840",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Hamam pue Lemon Flower 3N 205",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "69",
    ExpiryDays: "510",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Detttol Original Soap 5N 265M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "265",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pepsodent 100g 69M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "69",
    ExpiryDays: "720",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pepsodent Whitening 80g 62M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "62",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "CloseUp 150g132M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "132",
    ExpiryDays: "540",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Vim Bar Lemon 4N 86M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "86",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Fena Superwash Plus 4M 76M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "76",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Comfort Fabric Conditiioner 430ml m120",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "120",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340211",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Comfort Fabric Conditiioner 210ml m58",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "58",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340211",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Ujala Supreme 75ml M35 free exo",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "35",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340211",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Cherry Blossom Black 40g M76",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "76",
    ExpiryDays: "480",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Cherry Blossom Dark Tan 15g M47",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "47",
    ExpiryDays: "600",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Cherry Blossom Liquid Shoe Polish 75ML M135",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "135",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Odomos Naturals 23g 32M",
    "Batch/Date of Manufacture": "2/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "32",
    ExpiryDays: "570",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Paper foil 1kg",
    "Batch/Date of Manufacture": "3/1/2025",
    Natures: "1",
    Wgt: "Non Food Item(Dispo)",
    Price: "190",
    ExpiryDays: "",
    Category: "Non Food Item(Dispo)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "760711",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Champion Phynel",
    "Batch/Date of Manufacture": "3/12/2025",
    Natures: "1",
    Wgt: "Non Food Item(Toilet)",
    Price: "35",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 5:10 PM",
    Item: "Gainda Glass Cleaner",
    "Batch/Date of Manufacture": "3/12/2025",
    Natures: "2",
    Wgt: "Non Food Item(Toilet)",
    Price: "80",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pocha",
    "Batch/Date of Manufacture": "3/12/2025",
    Natures: "3",
    Wgt: "Non Food Item(Toilet)",
    Price: "40",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "630710",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kids_Naughty Krishna Coloring Book",
    "Batch/Date of Manufacture": "3/17/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "99",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "AXE Shaving Cream",
    "Batch/Date of Manufacture": "3/18/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "51",
    ExpiryDays: "510",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330710",
    "GST %": "18",
  },
  {
    DateTime: "05-Nov-2025 9:16 PM",
    Item: "Gillette Shaving Foam",
    "Batch/Date of Manufacture": "3/18/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "90",
    ExpiryDays: "900",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330710",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "VI-John Shaving Cream 30 gm",
    "Batch/Date of Manufacture": "3/18/2025",
    Natures: "11",
    Wgt: "Non Food Item",
    Price: "30",
    ExpiryDays: "660",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330710",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "VI-John Shaving Cream 70gm",
    "Batch/Date of Manufacture": "3/18/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "40",
    ExpiryDays: "1080",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330710",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Wet Wippes",
    "Batch/Date of Manufacture": "3/21/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "95",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Cookies Box",
    "Batch/Date of Manufacture": "3/22/2025",
    Natures: "16",
    Wgt: "Non Food Item(Dispo)",
    Price: "15",
    ExpiryDays: "NA",
    Category: "Non Food Item(Dispo)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "392310",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette Mach 3  Turbo 4N 649",
    "Batch/Date of Manufacture": "4/2/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "649",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Vikas Shaving System M27",
    "Batch/Date of Manufacture": "4/2/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "27",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Cherry Blossom Dark Tan 40g  M76",
    "Batch/Date of Manufacture": "4/2/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "76",
    ExpiryDays: "390",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pepsodent 100g 69M",
    "Batch/Date of Manufacture": "4/2/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "69",
    ExpiryDays: "720",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Detttol Original Soap 5N 175M",
    "Batch/Date of Manufacture": "4/2/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "175",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Odomos 23g 30M",
    "Batch/Date of Manufacture": "4/2/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "31",
    ExpiryDays: "420",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "20-Oct-2025 11:17 AM",
    Item: "Dettol Shaving Cream",
    "Batch/Date of Manufacture": "4/2/2025",
    Natures: "7",
    Wgt: "Non Food Item",
    Price: "93",
    ExpiryDays: "960",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330710",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Exo Anti Bacterial 90gm",
    "Batch/Date of Manufacture": "4/5/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "05-Nov-2025 8:15 PM",
    Item: "Ariel Perfect Wash 80gm",
    "Batch/Date of Manufacture": "4/5/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "12-Oct-2025 11:10 AM",
    Item: "Tide Double Power 75gm",
    "Batch/Date of Manufacture": "4/5/2025",
    Natures: "11",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 5:48 PM",
    Item: "Origano",
    "Batch/Date of Manufacture": "4/9/2025",
    Natures: "205",
    Wgt: "Food Item",
    Price: "500",
    ExpiryDays: "360",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "tutti frutti ",
    "Batch/Date of Manufacture": "5/1/2025",
    Natures: "800",
    Wgt: "Food Item",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "200600",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sukha Gola",
    "Batch/Date of Manufacture": "5/1/2025",
    Natures: "52",
    Wgt: "Food Item",
    Price: "400",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "170490",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Clinic Plus Pouch",
    "Batch/Date of Manufacture": "5/3/2025",
    Natures: "36",
    Wgt: "Non Food Item",
    Price: "0.5",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "NIP Bar",
    "Batch/Date of Manufacture": "5/4/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Ghadi Detetgent Cake 165gm 10M",
    "Batch/Date of Manufacture": "5/4/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kiwi Shoe Polish 15g",
    "Batch/Date of Manufacture": "5/4/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "44",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Garbage Bag XL",
    "Batch/Date of Manufacture": "5/4/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "110",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "392310",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Good Knight Mosquito Agarbatti ",
    "Batch/Date of Manufacture": "5/4/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "120",
    ExpiryDays: "650",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Hamam pue Lemon Flower 3N 220",
    "Batch/Date of Manufacture": "5/4/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "220",
    ExpiryDays: "510",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 2:14 PM",
    Item: "Sabut Dana Mota ",
    "Batch/Date of Manufacture": "5/11/2025",
    Natures: "500",
    Wgt: "Non Food Item",
    Price: "100",
    ExpiryDays: "180",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100890",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "MDH kasturi Methi",
    "Batch/Date of Manufacture": "5/16/2025",
    Natures: "123",
    Wgt: "Food Item",
    Price: "29",
    ExpiryDays: "270",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Duracel",
    "Batch/Date of Manufacture": "5/23/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "22",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "850610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sarso Khal",
    "Batch/Date of Manufacture": "5/23/2025",
    Natures: "11000",
    Wgt: "Non Food Item",
    Price: "40",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "230990",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "5 To 6 size",
    "Batch/Date of Manufacture": "5/31/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "250",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "01-Nov-2025 1:22 PM",
    Item: "Carab Powder",
    "Batch/Date of Manufacture": "6/3/2025",
    Natures: "992",
    Wgt: "Food Item",
    Price: "180",
    ExpiryDays: "360",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Poha(500gm)",
    "Batch/Date of Manufacture": "6/12/2025",
    Natures: "2478",
    Wgt: "Food Item",
    Price: "35",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "190410",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "5 To 6 size",
    "Batch/Date of Manufacture": "6/20/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "250",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Custered Powder",
    "Batch/Date of Manufacture": "6/25/2025",
    Natures: "4",
    Wgt: "Food Item",
    Price: "43",
    ExpiryDays: "730",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190190",
    "GST %": "12",
  },
  {
    DateTime: "15-Oct-2025 4:27 PM",
    Item: "Corn flacks",
    "Batch/Date of Manufacture": "6/25/2025",
    Natures: "1973",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190410",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Poha(500gm)",
    "Batch/Date of Manufacture": "7/1/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "35",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "190410",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dant Kanti Toothpaste 100gm",
    "Batch/Date of Manufacture": "7/2/2025",
    Natures: "2",
    Wgt: "Rasan",
    Price: "60",
    ExpiryDays: "540",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dant Kanti 45g 20M",
    "Batch/Date of Manufacture": "7/2/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "20",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 1:21 PM",
    Item: "Kanodia Til oil",
    "Batch/Date of Manufacture": "7/2/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "215",
    ExpiryDays: "300",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "151550",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Ariel PerfectWash1kg",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "138",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gainda Glass Cleaner",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "5",
    Wgt: "Non Food Item(Toilet)",
    Price: "80",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "22-Oct-2025 6:13 PM",
    Item: "Fena Mahabar Advanced 240gm",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "8",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Duracell Pancil Cell",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "22",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "850610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Nippo",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "13",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "850610",
    "GST %": "18",
  },
  {
    DateTime: "18-Oct-2025 5:12 PM",
    Item: "Nippo Pancil Cell",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "12",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "850610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dove Hair Fall 180ml M183",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "183",
    ExpiryDays: "360",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Colgate Max Fresh 91G 74",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "74",
    ExpiryDays: "720",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Cologate Strong Teeth 200g 135M",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "135",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "18-Oct-2025 6:40 PM",
    Item: "Gillette Guard",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "6",
    Wgt: "Rasan",
    Price: "25",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "11-Oct-2025 4:27 PM",
    Item: "Oral B Crisscross  M160",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "160",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 5:10 PM",
    Item: "Oral B Crisscross  M190",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "7",
    Wgt: "Non Food Item",
    Price: "190",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Oral B Ultratin M150",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "150",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Oral B Crisscross  M198",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "6",
    Wgt: "Non Food Item",
    Price: "198",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pepsodent Soft M110",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "110",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Oral B Ultratin  Green M150",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "150",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960321",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette  7o' Clock Sterling M 100",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "100",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette  7o' Clock Permasharp",
    "Batch/Date of Manufacture": "7/3/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "35",
    ExpiryDays: "1100",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Oats Seeds",
    "Batch/Date of Manufacture": "1/1/1970",
    Natures: "1000",
    Wgt: "Food Item",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100490",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Tez Patta",
    "Batch/Date of Manufacture": "7/4/2025",
    Natures: "78",
    Wgt: "Food Item",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "06-Nov-2025 8:24 PM",
    Item: "Fool Jadhu",
    "Batch/Date of Manufacture": "7/4/2025",
    Natures: "12",
    Wgt: "Non Food Item(Toilet)",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960310",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Oats Seeds",
    "Batch/Date of Manufacture": "7/4/2025",
    Natures: "4500",
    Wgt: "Food Item",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100490",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 9:17 PM",
    Item: "Salt Saida",
    "Batch/Date of Manufacture": "7/4/2025",
    Natures: "7966",
    Wgt: "Food Item",
    Price: "60",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "250100",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sabut Dana Mota ",
    "Batch/Date of Manufacture": "7/5/2025",
    Natures: "1000",
    Wgt: "Non Food Item",
    Price: "100",
    ExpiryDays: "180",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100890",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dabur Amla Hair Oil 180Ml",
    "Batch/Date of Manufacture": "7/6/2025",
    Natures: "4",
    Wgt: "Rasan",
    Price: "100",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "08-Nov-2025 10:22 AM",
    Item: "Dabur Amla Hair Oil 136ML",
    "Batch/Date of Manufacture": "7/6/2025",
    Natures: "9",
    Wgt: "Rasan",
    Price: "54",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Odonil Air freshener 55M",
    "Batch/Date of Manufacture": "7/6/2025",
    Natures: "5",
    Wgt: "Rasan",
    Price: "215",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330741",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Pears Soft & fresh Soap 300g 4N 350M",
    "Batch/Date of Manufacture": "7/8/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "88",
    ExpiryDays: "510",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Thandai",
    "Batch/Date of Manufacture": "7/8/2025",
    Natures: "1",
    Wgt: "Food Item",
    Price: "71",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "07-Nov-2025 2:07 PM",
    Item: "Sabhut Kali Mirch",
    "Batch/Date of Manufacture": "7/11/2025",
    Natures: "73",
    Wgt: "Food Item(Rasan)",
    Price: "1000",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090411",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dettol Antiseptic Liquid Refill 650ML",
    "Batch/Date of Manufacture": "7/11/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "109",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Safed Matra",
    "Batch/Date of Manufacture": "7/11/2025",
    Natures: "7000",
    Wgt: "Food Item",
    Price: "70",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "MDH kasturi Methi",
    "Batch/Date of Manufacture": "7/11/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "29",
    ExpiryDays: "270",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Urad Chilka",
    "Batch/Date of Manufacture": "7/11/2025",
    Natures: "2000",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071320",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Thandai",
    "Batch/Date of Manufacture": "7/11/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "71",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "18-Oct-2025 7:46 PM",
    Item: "Jadhu",
    "Batch/Date of Manufacture": "7/11/2025",
    Natures: "9",
    Wgt: "Non Food Item(Toilet)",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960310",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dove Hair Fall 180ml M183",
    "Batch/Date of Manufacture": "7/13/2025",
    Natures: "6",
    Wgt: "Non Food Item",
    Price: "183",
    ExpiryDays: "360",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sabut Dana Mota ",
    "Batch/Date of Manufacture": "7/13/2025",
    Natures: "2500",
    Wgt: "Non Food Item",
    Price: "100",
    ExpiryDays: "180",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100890",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "MDH kasturi Methi",
    "Batch/Date of Manufacture": "7/13/2025",
    Natures: "100",
    Wgt: "Food Item",
    Price: "29",
    ExpiryDays: "270",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Note Book",
    "Batch/Date of Manufacture": "7/15/2025",
    Natures: "45",
    Wgt: "Rasan",
    Price: "15",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "482020",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Salt Saida",
    "Batch/Date of Manufacture": "7/15/2025",
    Natures: "30",
    Wgt: "Food Item",
    Price: "60",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "250100",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 1:53 PM",
    Item: "Seviya",
    "Batch/Date of Manufacture": "7/15/2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "10",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190230",
    "GST %": "5",
  },
  {
    DateTime: "10-Oct-2025 4:25 PM",
    Item: "Exo Steel Junna",
    "Batch/Date of Manufacture": "7/15/2025",
    Natures: "21",
    Wgt: "Non Food Item",
    Price: "15",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "732310",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Parachute Cocount oil 175ml M82",
    "Batch/Date of Manufacture": "7/15/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "71",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "151319",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dhoom Scouring Pad",
    "Batch/Date of Manufacture": "7/16/2025",
    Natures: "12",
    Wgt: "Non Food Item(Toilet)",
    Price: "15",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "680510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Clinic Plus Pouch",
    "Batch/Date of Manufacture": "7/16/2025",
    Natures: "64",
    Wgt: "Non Food Item",
    Price: "0.5",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "24-Oct-2025 5:07 PM",
    Item: "Indulekha shampoo seshe 10",
    "Batch/Date of Manufacture": "7/16/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "2",
    ExpiryDays: "120",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Rin Bar 1N 10M",
    "Batch/Date of Manufacture": "7/16/2025",
    Natures: "9",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "05-Nov-2025 6:49 PM",
    Item: "Steel Junna",
    "Batch/Date of Manufacture": "7/19/2025",
    Natures: "12",
    Wgt: "Non Food Item(Toilet)",
    Price: "15",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "732310",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 8:41 AM",
    Item: "Soof",
    "Batch/Date of Manufacture": "7/19/2025",
    Natures: "84",
    Wgt: "Food Item(Rasan)",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090999",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Odomos 23g 30M",
    "Batch/Date of Manufacture": "7/20/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "31",
    ExpiryDays: "420",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "29-Oct-2025 10:40 AM",
    Item: "Surf Excel Easy Wash 3kg",
    "Batch/Date of Manufacture": "7/22/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Xpert Double Action",
    "Batch/Date of Manufacture": "7/23/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "60",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "22-Oct-2025 6:13 PM",
    Item: "Enzo All In One Liquid 1kg",
    "Batch/Date of Manufacture": "7/24/2025",
    Natures: "2",
    Wgt: "Rasan",
    Price: "90",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "18-Oct-2025 1:02 PM",
    Item: "Johnsons Small Wipes",
    "Batch/Date of Manufacture": "7/24/2025",
    Natures: "10",
    Wgt: "Rasan",
    Price: "75",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "481820",
    "GST %": "18",
  },
  {
    DateTime: "12-Oct-2025 11:10 AM",
    Item: "Oyo Baby Big Wipes",
    "Batch/Date of Manufacture": "7/24/2025",
    Natures: "2",
    Wgt: "Rasan",
    Price: "99",
    ExpiryDays: "1000",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "481820",
    "GST %": "18",
  },
  {
    DateTime: "07-Nov-2025 1:24 PM",
    Item: "Pitambari Shining",
    "Batch/Date of Manufacture": "7/24/2025",
    Natures: "2",
    Wgt: "Rasan",
    Price: "26",
    ExpiryDays: "760",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "kellogg's corn flakes",
    "Batch/Date of Manufacture": "7/24/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "203",
    ExpiryDays: "80",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190410",
    "GST %": "12",
  },
  {
    DateTime: "12-Nov-2025 1:17 PM",
    Item: "Sugar",
    "Batch/Date of Manufacture": "7/27/2025",
    Natures: "6996",
    Wgt: "Food Item",
    Price: "50",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "170113",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:15 PM",
    Item: "LPG",
    "Batch/Date of Manufacture": "7/27/2025",
    Natures: "0.8",
    Wgt: "Non Food Item",
    Price: "950",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "271119",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Baba scotch brite",
    "Batch/Date of Manufacture": "7/29/2025",
    Natures: "7",
    Wgt: "Non Food Item(Toilet)",
    Price: "15",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "680510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "fortune soya oil",
    "Batch/Date of Manufacture": "7/29/2025",
    Natures: "8",
    Wgt: "Rasan",
    Price: "145",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "150710",
    "GST %": "5",
  },
  {
    DateTime: "03-Nov-2025 8:11 PM",
    Item: "Methi Seeds",
    "Batch/Date of Manufacture": "7/30/2025",
    Natures: "682",
    Wgt: "Food Item(Rasan)",
    Price: "280",
    ExpiryDays: "200",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "08-Nov-2025 3:54 PM",
    Item: "Himalaya Neem face Wash",
    "Batch/Date of Manufacture": "7/30/2025",
    Natures: "5",
    Wgt: "Rasan",
    Price: "85",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330410",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "555 Bartan Bar 500gm",
    "Batch/Date of Manufacture": "7/30/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "50",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "05-Nov-2025 8:25 PM",
    Item: "Surf Excel Easy Wash 1kg",
    "Batch/Date of Manufacture": "7/30/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "144",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "04-Nov-2025 12:47 PM",
    Item: "Exo Anti Bacterial 250gm",
    "Batch/Date of Manufacture": "7/30/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "31",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Baking Soda",
    "Batch/Date of Manufacture": "7/31/2025",
    Natures: "1",
    Wgt: "Food Item(Rasan)",
    Price: "32",
    ExpiryDays: "635",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "283630",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Sliver foil 1kg",
    "Batch/Date of Manufacture": "8/2/2025",
    Natures: "1",
    Wgt: "Dispo",
    Price: "490",
    ExpiryDays: "720",
    Category: "Dispo",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "760711",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Laxman Rekha",
    "Batch/Date of Manufacture": "8/2/2025",
    Natures: "7",
    Wgt: "Rasan",
    Price: "17",
    ExpiryDays: "270",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 5:08 PM",
    Item: "Vermicelli Roasted 500gm",
    "Batch/Date of Manufacture": "8/3/2025",
    Natures: "4886",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190230",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "No-1 Soap 500gm",
    "Batch/Date of Manufacture": "8/3/2025",
    Natures: "4",
    Wgt: "Rasan",
    Price: "144",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "26-Oct-2025 2:17 PM",
    Item: "Rin Fabric Whitener ALA 500ml m89",
    "Batch/Date of Manufacture": "8/3/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "89",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340211",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Soyabeen Dal",
    "Batch/Date of Manufacture": "8/3/2025",
    Natures: "2000",
    Wgt: "Rasan",
    Price: "120",
    ExpiryDays: "240",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "120810",
    "GST %": "0",
  },
  {
    DateTime: "18-Oct-2025 4:16 PM",
    Item: "Pumpkin Seeds",
    "Batch/Date of Manufacture": "8/4/2025",
    Natures: "12",
    Wgt: "Rasan",
    Price: "195",
    ExpiryDays: "320",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "120991",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Rakhi",
    "Batch/Date of Manufacture": "8/7/2025",
    Natures: "2410",
    Wgt: "non food item",
    Price: "1",
    ExpiryDays: "NA",
    Category: "non food item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "950510",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Vermicelli Roasted 500gm",
    "Batch/Date of Manufacture": "8/8/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190230",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sabut Dana Mota ",
    "Batch/Date of Manufacture": "8/8/2025",
    Natures: "10",
    Wgt: "Non Food Item",
    Price: "100",
    ExpiryDays: "180",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100890",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Seviya",
    "Batch/Date of Manufacture": "8/9/2025",
    Natures: "20",
    Wgt: "Food Item",
    Price: "10",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190230",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Amul Fresh Cream 1000g ",
    "Batch/Date of Manufacture": "8/9/2025",
    Natures: "12",
    Wgt: "Food Item",
    Price: "230",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "040121",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 8:36 AM",
    Item: "Godrej Handwash 725ML",
    "Batch/Date of Manufacture": "8/9/2025",
    Natures: "3",
    Wgt: "Rasan",
    Price: "95",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 5:49 PM",
    Item: "Sarso Seed",
    "Batch/Date of Manufacture": "8/9/2025",
    Natures: "950",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "120799",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Good Knight Mosquito Agarbatti ",
    "Batch/Date of Manufacture": "8/12/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "120",
    ExpiryDays: "650",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Nutrela soya chunks Pkt 10rs",
    "Batch/Date of Manufacture": "8/12/2025",
    Natures: "9",
    Wgt: "Rasan",
    Price: "10",
    ExpiryDays: "90",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21061000",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Surf Excel Stain Eraser 800g 4N 125M",
    "Batch/Date of Manufacture": "8/12/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "127",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Umbrella(2 Fold)",
    "Batch/Date of Manufacture": "8/14/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "160",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "660110",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Umbrella(3 Fold)",
    "Batch/Date of Manufacture": "8/14/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "200",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "660110",
    "GST %": "12",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Gainda Phynel ",
    "Batch/Date of Manufacture": "8/14/2025",
    Natures: "7",
    Wgt: "Non Food Item(Toilet)",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dove Intense Repair 175ml M230",
    "Batch/Date of Manufacture": "8/14/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "77",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "30-Oct-2025 3:52 PM",
    Item: "Rajdhani Seviya",
    "Batch/Date of Manufacture": "8/14/2025",
    Natures: "7",
    Wgt: "Food Item",
    Price: "24",
    ExpiryDays: "360",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190230",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 12:55 PM",
    Item: "Designer Cake Charges",
    "Batch/Date of Manufacture": "8/17/2025",
    Natures: "700",
    Wgt: "Bakery",
    Price: "1",
    ExpiryDays: "NA",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 1:21 PM",
    Item: "Honey Multi Flora 250g",
    "Batch/Date of Manufacture": "8/18/2025",
    Natures: "25498",
    Wgt: "Food Item",
    Price: "1000",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040900",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Donor Prasad",
    "Batch/Date of Manufacture": "8/23/2025",
    Natures: "69",
    Wgt: "Bakery",
    Price: "50",
    ExpiryDays: "120",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "14-Oct-2025 4:59 PM",
    Item: "Cologate Max Fresh 91g 75M",
    "Batch/Date of Manufacture": "8/27/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "75",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Ajwine Seed",
    "Batch/Date of Manufacture": "8/27/2025",
    Natures: "509",
    Wgt: "Food Item",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "090932",
    "GST %": "5",
  },
  {
    DateTime: "18-Oct-2025 8:01 PM",
    Item: "Duster",
    "Batch/Date of Manufacture": "8/27/2025",
    Natures: "2",
    Wgt: "Non Food Item(Toilet)",
    Price: "10",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "630710",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Vermicelli Roasted 500gm",
    "Batch/Date of Manufacture": "8/27/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190230",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 7:52 PM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "8/30/2025",
    Natures: "940",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Clinic Plus Pouch",
    "Batch/Date of Manufacture": "8/30/2025",
    Natures: "50",
    Wgt: "Non Food Item",
    Price: "0.5",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Clinic Plus Pouch .5Rs",
    "Batch/Date of Manufacture": "8/30/2025",
    Natures: "25",
    Wgt: "Non Food Item",
    Price: "1",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 4:01 PM",
    Item: "Pav Bhaji Masala",
    "Batch/Date of Manufacture": "9/2/2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "95",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091091",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 9:24 AM",
    Item: "Methai made",
    "Batch/Date of Manufacture": "9/2/2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "129",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Icying Pineaaple",
    "Batch/Date of Manufacture": "9/4/2025",
    Natures: "508",
    Wgt: "Food Item",
    Price: "650",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "21069099",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 4:49 PM",
    Item: "Sabhut Lal Mirch",
    "Batch/Date of Manufacture": "9/4/2025",
    Natures: "87",
    Wgt: "Food Item(Rasan)",
    Price: "250",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "09042110",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Disposible Plates",
    "Batch/Date of Manufacture": "9/5/2025",
    Natures: "9",
    Wgt: "Non Food Item",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "482320",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Godrej Room Freshner Spray",
    "Batch/Date of Manufacture": "9/6/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "98",
    ExpiryDays: "480",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330741",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Vermicelli Roasted 500gm",
    "Batch/Date of Manufacture": "9/8/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190230",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Exo Anti Bacterial 90gm",
    "Batch/Date of Manufacture": "9/8/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "10-Nov-2025 8:54 PM",
    Item: "Chana Masala",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "3",
    Wgt: "Food Item",
    Price: "95",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091091",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Wheel 2 in 1 1kg",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "75",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "18-Oct-2025 8:57 PM",
    Item: "Vim Dishwash Liquid 250Ml M55",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "55",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 3:03 PM",
    Item: "Surf Excel easy wash 80gm",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "7",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "29-Oct-2025 4:42 PM",
    Item: "Scotch Brite",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "5",
    Wgt: "Non Food Item(Toilet)",
    Price: "10",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "680510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Good Knight Mosquito Agarbatti ",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "120",
    ExpiryDays: "650",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Surf Excel Matic Top Load 1L",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "149",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Comfort Fabric Conditiioner 210ml m58",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "58",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340211",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Ghadi Detetgent Powder 1000gm",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "71",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "14-Oct-2025 4:59 PM",
    Item: "Dove conditioner 175ml M249",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "249",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "08-Nov-2025 3:54 PM",
    Item: "Hansaplast waterproof bandage",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "45",
    Wgt: "Rasan",
    Price: "3",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "300510",
    "GST %": "12",
  },
  {
    DateTime: "13-Nov-2025 12:14 PM",
    Item: "Vim Dishwash Liquid 500Ml M130",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "3",
    Wgt: "Rasan",
    Price: "150",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "18-Oct-2025 10:01 AM",
    Item: "Dove Shampoo 100ml M99",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "99",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Clinic Plus Shampoo 100ml M75",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "2",
    Wgt: "Rasan",
    Price: "126",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sensodyne Fresh Mint 75g 140M",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "140",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "9/9/2025",
    Natures: "1250",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "9/11/2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "09-Oct-2025 7:58 PM",
    Item: "Vatika Plus Pouch",
    "Batch/Date of Manufacture": "9/11/2025",
    Natures: "24",
    Wgt: "Rasan",
    Price: "1",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Organic Besan with fiber",
    "Batch/Date of Manufacture": "9/15/2025",
    Natures: "100",
    Wgt: "Food Item",
    Price: "130",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "110629",
    "GST %": "0",
  },
  {
    DateTime: "29-Oct-2025 1:11 PM",
    Item: "Special Khand",
    "Batch/Date of Manufacture": "9/15/2025",
    Natures: "10",
    Wgt: "Rasan",
    Price: "95",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "170114",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Methi Seeds",
    "Batch/Date of Manufacture": "9/16/2025",
    Natures: "1000",
    Wgt: "Food Item(Rasan)",
    Price: "280",
    ExpiryDays: "200",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "01-Nov-2025 2:39 PM",
    Item: "Black Salt 100G PKT",
    "Batch/Date of Manufacture": "9/16/2025",
    Natures: "6",
    Wgt: "Food Item",
    Price: "10",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "250100",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Urad Chilka",
    "Batch/Date of Manufacture": "9/16/2025",
    Natures: "2500",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071320",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Safed Matra",
    "Batch/Date of Manufacture": "9/16/2025",
    Natures: "2500",
    Wgt: "Food Item",
    Price: "70",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 4:49 PM",
    Item: "Macaroni Suji 500gm",
    "Batch/Date of Manufacture": "9/16/2025",
    Natures: "4",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "190219",
    "GST %": "12",
  },
  {
    DateTime: "26-Oct-2025 7:43 PM",
    Item: "Nutrela",
    "Batch/Date of Manufacture": "9/16/2025",
    Natures: "3",
    Wgt: "Rasan",
    Price: "49",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21061000",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Salt Saida",
    "Batch/Date of Manufacture": "9/16/2025",
    Natures: "10000",
    Wgt: "Food Item",
    Price: "60",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "250100",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "9/18/2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Babubosha",
    "Batch/Date of Manufacture": "9/18/2025",
    Natures: "6038",
    Wgt: "Vegetables (Kg)",
    Price: "300",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "999900",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 4:01 PM",
    Item: "Sambhar Masala",
    "Batch/Date of Manufacture": "9/18/2025",
    Natures: "6",
    Wgt: "Food Item",
    Price: "95",
    ExpiryDays: "30",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091091",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 8:54 PM",
    Item: "Cookies Coconut",
    "Batch/Date of Manufacture": "9/19/2025",
    Natures: "1",
    Wgt: "Bakery",
    Price: "170",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette Guard Blade",
    "Batch/Date of Manufacture": "9/20/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "14",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Carab Powder",
    "Batch/Date of Manufacture": "9/21/2025",
    Natures: "16",
    Wgt: "Food Item",
    Price: "180",
    ExpiryDays: "360",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Choti Elaichi",
    "Batch/Date of Manufacture": "9/21/2025",
    Natures: "102",
    Wgt: "Food Item",
    Price: "4000",
    ExpiryDays: "3650",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090831",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Anar dana",
    "Batch/Date of Manufacture": "9/23/2025",
    Natures: "400",
    Wgt: "Rasan",
    Price: "800",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090999",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 2:58 PM",
    Item: "Lobhiya Dal",
    "Batch/Date of Manufacture": "9/23/2025",
    Natures: "1998",
    Wgt: "Rasan",
    Price: "120",
    ExpiryDays: "90",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 4:49 PM",
    Item: "Kabuli Chole ",
    "Batch/Date of Manufacture": "9/23/2025",
    Natures: "2226",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071333",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gillette Guard Blade",
    "Batch/Date of Manufacture": "9/23/2025",
    Natures: "10",
    Wgt: "Rasan",
    Price: "14",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 3:43 PM",
    Item: "Eno Lemon flavour",
    "Batch/Date of Manufacture": "9/24/2025",
    Natures: "4",
    Wgt: "Food Item",
    Price: "66",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "300490",
    "GST %": "12",
  },
  {
    DateTime: "14-Nov-2025 12:20 PM",
    Item: "Ragi Kaju Cookies ",
    "Batch/Date of Manufacture": "9/25/2025",
    Natures: "4",
    Wgt: "Bakery",
    Price: "190",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "01-Nov-2025 2:39 PM",
    Item: "Tops Vinager",
    "Batch/Date of Manufacture": "9/25/2025",
    Natures: "11",
    Wgt: "Rasan",
    Price: "62",
    ExpiryDays: "360",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "220900",
    "GST %": "12",
  },
  {
    DateTime: "18-Oct-2025 4:39 PM",
    Item: "T-shirts S size",
    "Batch/Date of Manufacture": "9/25/2025",
    Natures: "13",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "T-shirts XXL size",
    "Batch/Date of Manufacture": "9/25/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "T-shirts XL size",
    "Batch/Date of Manufacture": "9/25/2025",
    Natures: "7",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 2:14 PM",
    Item: "T-shirts L size",
    "Batch/Date of Manufacture": "9/25/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 1:24 PM",
    Item: "Rice Tubar",
    "Batch/Date of Manufacture": "9/26/2025",
    Natures: "1600",
    Wgt: "Food Item",
    Price: "80",
    ExpiryDays: "720",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100630",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Soyabeen Wadi(250gm)",
    "Batch/Date of Manufacture": "9/26/2025",
    Natures: "15.5",
    Wgt: "Food Item(Rasan)",
    Price: "30",
    ExpiryDays: "180",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21061000",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Lifebuoy Germ Expert 4 Unit 175M",
    "Batch/Date of Manufacture": "9/26/2025",
    Natures: "3",
    Wgt: "Rasan",
    Price: "40",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Dabur Amla Hair Oil 63ML",
    "Batch/Date of Manufacture": "9/26/2025",
    Natures: "6",
    Wgt: "Rasan",
    Price: "20",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "06-Nov-2025 8:57 PM",
    Item: "Ragi Almonds Cookies ",
    "Batch/Date of Manufacture": "9/27/2025",
    Natures: "1",
    Wgt: "Food Item",
    Price: "190",
    ExpiryDays: "35",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "18-Oct-2025 12:51 PM",
    Item: "Match Box",
    "Batch/Date of Manufacture": "9/27/2025",
    Natures: "5",
    Wgt: "Rasan",
    Price: "10",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "360500",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Xpert Double Action",
    "Batch/Date of Manufacture": "9/27/2025",
    Natures: "4",
    Wgt: "Rasan",
    Price: "60",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Milk Powder",
    "Batch/Date of Manufacture": "9/27/2025",
    Natures: "500",
    Wgt: "Food Item",
    Price: "450",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040221",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Amul Fresh Cream 1000g ",
    "Batch/Date of Manufacture": "9/28/2025",
    Natures: "7",
    Wgt: "Food Item",
    Price: "230",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "040121",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Ghee(NHP)",
    "Batch/Date of Manufacture": "9/28/2025",
    Natures: "5",
    Wgt: "Food Item",
    Price: "960",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "040590",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "9/30/2025",
    Natures: "8456",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "16-Oct-2025 12:22 PM",
    Item: "Tinda",
    "Batch/Date of Manufacture": "9/30/2025",
    Natures: "5738",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "31-Oct-2025 3:08 PM",
    Item: "Moti Achar Mirch",
    "Batch/Date of Manufacture": "9/30/2025",
    Natures: "64",
    Wgt: "Vegetables (Kg)",
    Price: "120",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Rajdhani Poha(500gm)",
    "Batch/Date of Manufacture": "9/30/2025",
    Natures: "1011",
    Wgt: "Food Item",
    Price: "50",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "110419",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Pansari Poha(500gm)",
    "Batch/Date of Manufacture": "9/30/2025",
    Natures: "61",
    Wgt: "Food Item",
    Price: "42",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "110290",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "10/1/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "31-Oct-2025 11:20 AM",
    Item: "kakore",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "317",
    Wgt: "Vegetables (Kg)",
    Price: "110",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "17-Oct-2025 4:17 PM",
    Item: "Jimikhand",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "108",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "071490",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Gola",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "10",
    Wgt: "Food Item(Rasan)",
    Price: "400",
    ExpiryDays: "180",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "170490",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Ganna",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "9",
    Wgt: "Vegetables (Kg)",
    Price: "40",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "121299",
    "GST %": "0",
  },
  {
    DateTime: "12-Oct-2025 11:10 AM",
    Item: "Nature Rose Sharbat",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "19",
    Wgt: "Rasan",
    Price: "160",
    ExpiryDays: "60",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kabuli Chole ",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "2000",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071333",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Safed Matra",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "1500",
    Wgt: "Food Item",
    Price: "70",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "T-shirts 34 size kids",
    "Batch/Date of Manufacture": "10/2/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "07-Oct-2025 6:20 PM",
    Item: "Baby Patatao",
    "Batch/Date of Manufacture": "10/4/2025",
    Natures: "172",
    Wgt: "Vegetables (Kg)",
    Price: "25",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070190",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "Sweet corn",
    "Batch/Date of Manufacture": "10/4/2025",
    Natures: "2456",
    Wgt: "Vegetables",
    Price: "25",
    ExpiryDays: "7",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "071040",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 9:30 PM",
    Item: "Surf Excel stain eraser 100gm",
    "Batch/Date of Manufacture": "10/5/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Lifebuoy Germ Protection Handwash 190ML M95",
    "Batch/Date of Manufacture": "10/5/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "95",
    ExpiryDays: "150",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "10-Nov-2025 11:14 AM",
    Item: "Makhana(medium)",
    "Batch/Date of Manufacture": "10/5/2025",
    Natures: "750",
    Wgt: "Food Item",
    Price: "1400",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "121299",
    "GST %": "0",
  },
  {
    DateTime: "29-Oct-2025 2:31 PM",
    Item: "Bajaj Almond Drop 285ml m205",
    "Batch/Date of Manufacture": "10/5/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "205",
    ExpiryDays: "750",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "30-Oct-2025 5:25 PM",
    Item: "Nature's Dhoop",
    "Batch/Date of Manufacture": "10/5/2025",
    Natures: "95",
    Wgt: "Rasan",
    Price: "2",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330741",
    "GST %": "18",
  },
  {
    DateTime: "27-Oct-2025 8:13 PM",
    Item: "Gainda Toilet Cleaner",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "4",
    Wgt: "Non Food Item(Toilet)",
    Price: "70",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Butter Paper 1kg",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "220",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "482320",
    "GST %": "12",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Arogya Powder",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "2",
    Wgt: "Rasan",
    Price: "70",
    ExpiryDays: "15",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Urad Duli",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "9550",
    Wgt: "Food Item",
    Price: "150",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071320",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 8:30 PM",
    Item: "Hing 100gm",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "3",
    Wgt: "Rasan",
    Price: "310",
    ExpiryDays: "540",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091011",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Hing Super",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "13",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "091011",
    "GST %": "5",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Sugar",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "10000",
    Wgt: "Food Item",
    Price: "50",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "170113",
    "GST %": "0",
  },
  {
    DateTime: "06-Oct-2025 11:53 PM",
    Item: "Kaccha Petha",
    "Batch/Date of Manufacture": "10/6/2025",
    Natures: "690",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "02-Nov-2025 3:28 PM",
    Item: "Soda Sikanji 300ML",
    "Batch/Date of Manufacture": "10/7/2025",
    Natures: "14.5",
    Wgt: "Food Item",
    Price: "30",
    ExpiryDays: "20",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "220290",
    "GST %": "0",
  },
  {
    DateTime: "14-Oct-2025 1:32 PM",
    Item: "Amrak",
    "Batch/Date of Manufacture": "10/8/2025",
    Natures: "528",
    Wgt: "Vegetables (Kg)",
    Price: "140",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "200190",
    "GST %": "12",
  },
  {
    DateTime: "10-Nov-2025 4:38 PM",
    Item: "crunchy cookies",
    "Batch/Date of Manufacture": "10/8/2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "40",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "26-Oct-2025 1:35 PM",
    Item: "Kajaki Hing 25gm",
    "Batch/Date of Manufacture": "10/8/2025",
    Natures: "3",
    Wgt: "Food Item",
    Price: "100",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "091011",
    "GST %": "5",
  },
  {
    DateTime: "08-Oct-2025 7:11 PM",
    Item: "T-shirts S size",
    "Batch/Date of Manufacture": "10/8/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "08-Oct-2025 7:11 PM",
    Item: "T-shirts L size",
    "Batch/Date of Manufacture": "10/8/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "08-Oct-2025 7:11 PM",
    Item: "T-shirts XXL size",
    "Batch/Date of Manufacture": "10/8/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "08-Oct-2025 7:11 PM",
    Item: "T-shirts M size",
    "Batch/Date of Manufacture": "10/8/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "350",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "610910",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 10:25 AM",
    Item: "Cheese",
    "Batch/Date of Manufacture": "10/9/2025",
    Natures: "408",
    Wgt: "Food Item",
    Price: "750",
    ExpiryDays: "10",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040690",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 9:44 AM",
    Item: "Daliya",
    "Batch/Date of Manufacture": "10/9/2025",
    Natures: "1020",
    Wgt: "Food Item",
    Price: "70",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "110319",
    "GST %": "0",
  },
  {
    DateTime: "10-Oct-2025 6:46 AM",
    Item: "Jimikhand",
    "Batch/Date of Manufacture": "10/10/2025",
    Natures: "500",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "071490",
    "GST %": "0",
  },
  {
    DateTime: "20-Oct-2025 7:54 PM",
    Item: "Knife With Cover",
    "Batch/Date of Manufacture": "10/10/2025",
    Natures: "4",
    Wgt: "Rasan",
    Price: "40",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821110",
    "GST %": "18",
  },
  {
    DateTime: "10-Oct-2025 5:58 PM",
    Item: "Knife",
    "Batch/Date of Manufacture": "10/10/2025",
    Natures: "20",
    Wgt: "Rasan",
    Price: "25",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821110",
    "GST %": "18",
  },
  {
    DateTime: "10-Oct-2025 7:33 PM",
    Item: "Icying Cho",
    "Batch/Date of Manufacture": "10/10/2025",
    Natures: "3200",
    Wgt: "Food Item",
    Price: "850",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "21069099",
    "GST %": "18",
  },
  {
    DateTime: "11-Oct-2025 9:03 AM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "10/11/2025",
    Natures: "25000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 2:16 PM",
    Item: "Oats Plain Cookies ",
    "Batch/Date of Manufacture": "10/11/2025",
    Natures: "3",
    Wgt: "Bakery",
    Price: "165",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "11-Oct-2025 9:55 PM",
    Item: "Toilet Bursh",
    "Batch/Date of Manufacture": "10/11/2025",
    Natures: "2",
    Wgt: "Non Food Item(Toilet)",
    Price: "90",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960310",
    "GST %": "18",
  },
  {
    DateTime: "12-Oct-2025 6:28 PM",
    Item: "Rice Tubar",
    "Batch/Date of Manufacture": "10/12/2025",
    Natures: "30000",
    Wgt: "Food Item",
    Price: "80",
    ExpiryDays: "720",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100630",
    "GST %": "0",
  },
  {
    DateTime: "13-Oct-2025 10:24 AM",
    Item: "Wipper Medium",
    "Batch/Date of Manufacture": "10/13/2025",
    Natures: "1",
    Wgt: "Non Food Item(Toilet)",
    Price: "190",
    ExpiryDays: "NA",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "960310",
    "GST %": "18",
  },
  {
    DateTime: "13-Oct-2025 1:09 PM",
    Item: "Surf Excel Easy Wash 1kg",
    "Batch/Date of Manufacture": "10/13/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "144",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "14-Oct-2025 6:58 PM",
    Item: "Drum Stick",
    "Batch/Date of Manufacture": "10/14/2025",
    Natures: "352",
    Wgt: "Vegetables (Kg)",
    Price: "140",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080490",
    "GST %": "0",
  },
  {
    DateTime: "20-Oct-2025 7:58 PM",
    Item: "Karode",
    "Batch/Date of Manufacture": "10/14/2025",
    Natures: "400",
    Wgt: "Vegetables (Kg)",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "14-Oct-2025 10:32 AM",
    Item: "Dabur Red Tooth Paste 36Gm",
    "Batch/Date of Manufacture": "10/14/2025",
    Natures: "20",
    Wgt: "Rasan",
    Price: "20",
    ExpiryDays: "500",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "07-Nov-2025 2:07 PM",
    Item: "Fena Detergent 1000gm",
    "Batch/Date of Manufacture": "10/14/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "71",
    ExpiryDays: "180",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 5:27 PM",
    Item: "Alsi Seed",
    "Batch/Date of Manufacture": "10/15/2025",
    Natures: "912",
    Wgt: "Rasan",
    Price: "150",
    ExpiryDays: "700",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "120740",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Magaj",
    "Batch/Date of Manufacture": "10/15/2025",
    Natures: "700",
    Wgt: "Food Item",
    Price: "1000",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "120779",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Kala Chana",
    "Batch/Date of Manufacture": "10/15/2025",
    Natures: "2530",
    Wgt: "Food Item",
    Price: "108",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071332",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Pain oil",
    "Batch/Date of Manufacture": "10/15/2025",
    Natures: "19",
    Wgt: "Non Food Item",
    Price: "80",
    ExpiryDays: "180",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "300490",
    "GST %": "12",
  },
  {
    DateTime: "07-Nov-2025 10:16 AM",
    Item: "Ber",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "465",
    Wgt: "Vegetables",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 3:16 PM",
    Item: "Cookies Almond",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "4",
    Wgt: "Bakery",
    Price: "180",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "03-Nov-2025 11:55 AM",
    Item: "Dant Kanti Toothpaste 40gm",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "27",
    Wgt: "Rasan",
    Price: "10",
    ExpiryDays: "540",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "16-Oct-2025 3:07 PM",
    Item: "Dahi Nature",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "690",
    Wgt: "Food Item",
    Price: "120",
    ExpiryDays: "2",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040310",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 2:07 PM",
    Item: "Dettol Original Soap Rs 10",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "16-Oct-2025 5:59 PM",
    Item: "Colgate Strong Teeth",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "12",
    Wgt: "Non Food Item",
    Price: "134",
    ExpiryDays: "720",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "16-Oct-2025 5:59 PM",
    Item: "Gillette Guard Blade",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "30",
    Wgt: "Rasan",
    Price: "14",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "821210",
    "GST %": "18",
  },
  {
    DateTime: "20-Oct-2025 7:45 PM",
    Item: "Parachute oil 45ml",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "19",
    Wgt: "Non Food Item",
    Price: "20",
    ExpiryDays: "540",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "08-Nov-2025 3:04 PM",
    Item: "Jawar",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "250",
    Wgt: "Food Item",
    Price: "60",
    ExpiryDays: "15",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100790",
    "GST %": "0",
  },
  {
    DateTime: "06-Nov-2025 9:28 PM",
    Item: "Sensodyne Daily Protection",
    "Batch/Date of Manufacture": "10/16/2025",
    Natures: "6",
    Wgt: "Non Food Item",
    Price: "20",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 3:49 PM",
    Item: "NIP Bar pack of 4N 460 30",
    "Batch/Date of Manufacture": "10/17/2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "30",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "18-Oct-2025 9:42 AM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "18-Oct-2025 12:05 PM",
    Item: "Kiwi",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "6",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "081050",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 11:55 AM",
    Item: "Karela",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "3096",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "18-Oct-2025 10:02 AM",
    Item: "Ariel Perfect Wash 80gm",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "10",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 5:06 PM",
    Item: "Parachute Cocount oil 100ml M71",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "71",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330590",
    "GST %": "18",
  },
  {
    DateTime: "08-Nov-2025 2:28 PM",
    Item: "Bura",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "69",
    Wgt: "Food Item(Rasan)",
    Price: "60",
    ExpiryDays: "180",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "170114",
    "GST %": "5",
  },
  {
    DateTime: "03-Nov-2025 6:41 PM",
    Item: "Zip lock Medium",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "10",
    Wgt: "Non Food Item(Dispo)",
    Price: "150",
    ExpiryDays: "365",
    Category: "Non Food Item(Dispo)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "392310",
    "GST %": "18",
  },
  {
    DateTime: "26-Oct-2025 8:04 PM",
    Item: "Zip lock Samll",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "10",
    Wgt: "Non Food Item(Dispo)",
    Price: "99",
    ExpiryDays: "365",
    Category: "Non Food Item(Dispo)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "392310",
    "GST %": "18",
  },
  {
    DateTime: "29-Oct-2025 4:39 PM",
    Item: "Dhokala",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "195",
    Wgt: "Bakery",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Bakery",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "13-Nov-2025 5:21 PM",
    Item: "Saida Rock Salt",
    "Batch/Date of Manufacture": "10/18/2025",
    Natures: "20998",
    Wgt: "Food Item",
    Price: "70",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "250100",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 4:49 PM",
    Item: "White Till",
    "Batch/Date of Manufacture": "10/20/2025",
    Natures: "700",
    Wgt: "Food Item",
    Price: "230",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "120740",
    "GST %": "0",
  },
  {
    DateTime: "21-Oct-2025 9:17 AM",
    Item: "Jimikhand",
    "Batch/Date of Manufacture": "10/21/2025",
    Natures: "4000",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "071490",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 9:18 PM",
    Item: "Sem",
    "Batch/Date of Manufacture": "10/26/2025",
    Natures: "536",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "26-Oct-2025 12:30 PM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "10/26/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "27-Oct-2025 8:55 AM",
    Item: "Kaccha Petha",
    "Batch/Date of Manufacture": "1/1/1970",
    Natures: "1100",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "27-Oct-2025 8:55 AM",
    Item: "Karela",
    "Batch/Date of Manufacture": "1/1/1970",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:50 PM",
    Item: "Kundaru",
    "Batch/Date of Manufacture": "1/1/1970",
    Natures: "211",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "27-Oct-2025 2:07 PM",
    Item: "Pav",
    "Batch/Date of Manufacture": "10/27/2025",
    Natures: "48",
    Wgt: "Food Item",
    Price: "8.33",
    ExpiryDays: "2",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "27-Oct-2025 2:13 PM",
    Item: "Sem",
    "Batch/Date of Manufacture": "10/27/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "01-Nov-2025 9:42 PM",
    Item: "Olive Oil",
    "Batch/Date of Manufacture": "10/27/2025",
    Natures: "1988.89",
    Wgt: "Rasan",
    Price: "216",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "150910",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 6:13 PM",
    Item: "Spices Kashmiri Laal Mirch",
    "Batch/Date of Manufacture": "10/27/2025",
    Natures: "1.3",
    Wgt: "Food Item",
    Price: "110",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "090422",
    "GST %": "5",
  },
  {
    DateTime: "27-Oct-2025 4:19 PM",
    Item: "Kaccha Petha",
    "Batch/Date of Manufacture": "10/27/2025",
    Natures: "11000",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "27-Oct-2025 4:27 PM",
    Item: "Tez Patta",
    "Batch/Date of Manufacture": "10/27/2025",
    Natures: "1000",
    Wgt: "Food Item",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "29-Oct-2025 9:16 PM",
    Item: "Tori",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "1858",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "31-Oct-2025 7:20 PM",
    Item: "Salgam",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "2398",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "28-Oct-2025 8:43 AM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "28-Oct-2025 8:43 AM",
    Item: "kakore",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "110",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "28-Oct-2025 8:43 AM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "1200",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 6:21 PM",
    Item: "Anar",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "191",
    Wgt: "Vegetables (Kg)",
    Price: "220",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "28-Oct-2025 10:26 AM",
    Item: "Oats Plain Cookies ",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "165",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "28-Oct-2025 10:31 AM",
    Item: "Surf Excel Small 75g",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "8",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Tooth Paste",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "25",
    Wgt: "Non Food Item",
    Price: "30",
    ExpiryDays: "90",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330610",
    "GST %": "18",
  },
  {
    DateTime: "01-Nov-2025 9:13 PM",
    Item: "Kuttu Seed",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "514",
    Wgt: "Food Item",
    Price: "165",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100890",
    "GST %": "0",
  },
  {
    DateTime: "28-Oct-2025 1:32 PM",
    Item: "Patanjali Neem Kanti Soap 3N 450GM",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "113",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 8:02 PM",
    Item: "Rice tibar",
    "Batch/Date of Manufacture": "10/28/2025",
    Natures: "2448",
    Wgt: "Food Item",
    Price: "60",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100630",
    "GST %": "0",
  },
  {
    DateTime: "29-Oct-2025 11:25 AM",
    Item: "Choliya",
    "Batch/Date of Manufacture": "10/29/2025",
    Natures: "5000",
    Wgt: "Vegetables",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "070810",
    "GST %": "0",
  },
  {
    DateTime: "29-Oct-2025 8:54 AM",
    Item: "Karode",
    "Batch/Date of Manufacture": "10/29/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 2:34 PM",
    Item: "Bhindi",
    "Batch/Date of Manufacture": "10/29/2025",
    Natures: "80",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 11:34 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "10/29/2025",
    Natures: "13566",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 10:25 AM",
    Item: "Diet mixture namkeen",
    "Batch/Date of Manufacture": "10/29/2025",
    Natures: "6.5",
    Wgt: "Food Item",
    Price: "125",
    ExpiryDays: "20",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "29-Oct-2025 3:47 PM",
    Item: "Chollaye Saag",
    "Batch/Date of Manufacture": "10/29/2025",
    Natures: "746",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 4:42 PM",
    Item: "Murmura Namkeen",
    "Batch/Date of Manufacture": "10/29/2025",
    Natures: "3",
    Wgt: "Food Item",
    Price: "90",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "30-Oct-2025 8:52 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "10/30/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "30-Oct-2025 8:52 AM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "10/30/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 1:03 PM",
    Item: "Gawaar",
    "Batch/Date of Manufacture": "10/30/2025",
    Natures: "678",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "01-Nov-2025 10:38 AM",
    Item: "Sarifa",
    "Batch/Date of Manufacture": "10/30/2025",
    Natures: "1249",
    Wgt: "Vegetables (Kg)",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "30-Oct-2025 10:23 AM",
    Item: "Ragi Almonds Cookies ",
    "Batch/Date of Manufacture": "10/30/2025",
    Natures: "8",
    Wgt: "Food Item",
    Price: "190",
    ExpiryDays: "35",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Soap Neem",
    "Batch/Date of Manufacture": "10/30/2025",
    Natures: "9",
    Wgt: "Non Food Item",
    Price: "60",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "10-Nov-2025 9:09 PM",
    Item: "Medicine",
    "Batch/Date of Manufacture": "10/30/2025",
    Natures: "369.07",
    Wgt: "Non Food Item",
    Price: "1",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "300490",
    "GST %": "12",
  },
  {
    DateTime: "11-Nov-2025 10:29 AM",
    Item: "Ragi Plain Cookies ",
    "Batch/Date of Manufacture": "10/31/2025",
    Natures: "1",
    Wgt: "Bakery",
    Price: "160",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "31-Oct-2025 4:32 PM",
    Item: "All Out Ultra 105M",
    "Batch/Date of Manufacture": "10/31/2025",
    Natures: "3",
    Wgt: "Non Food Item",
    Price: "105",
    ExpiryDays: "450",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "04-Nov-2025 8:14 PM",
    Item: "All Out Ultra Refill 1N 45Ml 85M",
    "Batch/Date of Manufacture": "10/31/2025",
    Natures: "2",
    Wgt: "Non Food Item",
    Price: "75",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380891",
    "GST %": "18",
  },
  {
    DateTime: "31-Oct-2025 4:28 PM",
    Item: "Tulasi maharani cut out",
    "Batch/Date of Manufacture": "10/31/2025",
    Natures: "50",
    Wgt: "Non Food Item",
    Price: "200",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "950510",
    "GST %": "12",
  },
  {
    DateTime: "01-Nov-2025 8:38 PM",
    Item: "Stuff Long Roll",
    "Batch/Date of Manufacture": "10/31/2025",
    Natures: "6",
    Wgt: "Bakery",
    Price: "30",
    ExpiryDays: "2",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 11:09 AM",
    Item: "Pasta Pipe 500gm",
    "Batch/Date of Manufacture": "10/31/2025",
    Natures: "9961.5",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "190219",
    "GST %": "12",
  },
  {
    DateTime: "14-Nov-2025 12:35 PM",
    Item: "Nimbu",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "206",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080550",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Giri Gola",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "-1",
    Wgt: "Vegetables",
    Price: "70",
    ExpiryDays: "NA",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "170490",
    "GST %": "12",
  },
  {
    DateTime: "01-Nov-2025 9:13 PM",
    Item: "Babubosha Red yellow",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "2419",
    Wgt: "Vegetables (Kg)",
    Price: "250",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:50 PM",
    Item: "Kheera",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "1118",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070700",
    "GST %": "0",
  },
  {
    DateTime: "01-Nov-2025 9:15 AM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "06-Nov-2025 2:12 PM",
    Item: "Cookies Elaichi",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "3",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "01-Nov-2025 10:27 AM",
    Item: "Oats Plain Cookies ",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "165",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "12-Nov-2025 12:12 PM",
    Item: "Oats & Raisin Cookies   ",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "4",
    Wgt: "Bakery",
    Price: "200",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 8:53 PM",
    Item: "Arhar Dal",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "190",
    Wgt: "Food Item",
    Price: "145",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071310",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Mung Duli",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "500",
    Wgt: "Food Item",
    Price: "130",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 7:52 PM",
    Item: "badam",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "4750",
    Wgt: "Food Item",
    Price: "1000",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "080212",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:03 PM",
    Item: "Sunslik Pouch 1Rs",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "11",
    Wgt: "Non Food Item",
    Price: "1",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 10:55 AM",
    Item: "Sabut Dana Sache Moti",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "2040",
    Wgt: "Food Item(Rasan)",
    Price: "130",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100890",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 3:02 PM",
    Item: "Gud",
    "Batch/Date of Manufacture": "11/1/2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "80",
    ExpiryDays: "30",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "170114",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 5:11 PM",
    Item: "Pizza Big",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "4",
    Wgt: "Bakery",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Bakery",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 10:48 AM",
    Item: "Pav Bhaji Masala",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "22",
    Wgt: "Food Item",
    Price: "95",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091091",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 11:12 AM",
    Item: "Dry Cake Chocolate",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "175",
    ExpiryDays: "7",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "02-Nov-2025 2:33 PM",
    Item: "Indulekha shampoo seshe 10",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "6",
    Wgt: "Non Food Item",
    Price: "2",
    ExpiryDays: "120",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "10-Nov-2025 9:21 PM",
    Item: "Dove Shampp Pouch 2Rs",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "19",
    Wgt: "Rasan",
    Price: "2",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 2:37 PM",
    Item: "Vanish Oxi Action",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "10",
    Wgt: "Rasan",
    Price: "15",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 2:42 PM",
    Item: "Ariel Perfect Wash 80gm",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "6",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 2:43 PM",
    Item: "Tide Double Power 75gm",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "11",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 2:45 PM",
    Item: "Surf Excel stain eraser 100gm",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "18",
    Wgt: "Non Food Item",
    Price: "10",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Vim Bar Lemon  1N 140g 10M",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "6",
    Wgt: "Rasan",
    Price: "10",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 5:10 PM",
    Item: "VIM Bar 300gm",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "13",
    Wgt: "Non Food Item",
    Price: "30",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 4:11 PM",
    Item: "Ghadi Detetgent Powder 1000gm",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "71",
    ExpiryDays: "730",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 4:11 PM",
    Item: "Diet mixture namkeen",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "5",
    Wgt: "Food Item",
    Price: "125",
    ExpiryDays: "20",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "02-Nov-2025 4:54 PM",
    Item: "Tide Double Powder 1kg",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "130",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 4:54 PM",
    Item: "Ariel PerfectWash1kg",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "138",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 4:54 PM",
    Item: "Surf Excel Easy Wash 1kg",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "7",
    Wgt: "Non Food Item",
    Price: "144",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 4:54 PM",
    Item: "Fena Detergent 1000gm",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "9",
    Wgt: "Non Food Item",
    Price: "71",
    ExpiryDays: "180",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 4:54 PM",
    Item: "Enzo All In One Liquid 1kg",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "4",
    Wgt: "Rasan",
    Price: "90",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "02-Nov-2025 4:55 PM",
    Item: "Pasta Pipe 500gm",
    "Batch/Date of Manufacture": "11/2/2025",
    Natures: "10000",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "190219",
    "GST %": "12",
  },
  {
    DateTime: "03-Nov-2025 10:39 AM",
    Item: "Nimbu",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080550",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:15 PM",
    Item: "Mosami",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "6317",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "03-Nov-2025 10:39 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 10:31 AM",
    Item: "Kinnu",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "2148",
    Wgt: "Vegetables (Kg)",
    Price: "150",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "03-Nov-2025 10:39 AM",
    Item: "Kheera",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070700",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 6:30 PM",
    Item: "Arbi",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "1752",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 9:51 AM",
    Item: "Kaccha Aam",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "530",
    Wgt: "Vegetables (Kg)",
    Price: "170",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080450",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:47 PM",
    Item: "Dry fruit choclate",
    "Batch/Date of Manufacture": "11/3/2025",
    Natures: "1",
    Wgt: "Food Item",
    Price: "30",
    ExpiryDays: "10",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "180690",
    "GST %": "18",
  },
  {
    DateTime: "04-Nov-2025 9:07 AM",
    Item: "Mosami",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "10000",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "06-Nov-2025 3:43 PM",
    Item: "Nariyal pani",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "5",
    Wgt: "Vegetables",
    Price: "65",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "080111",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 9:07 AM",
    Item: "Anar",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "10000",
    Wgt: "Vegetables (Kg)",
    Price: "220",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 9:07 AM",
    Item: "Kundaru",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 9:07 AM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 5:12 PM",
    Item: "Singhara",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "470",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080111",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 9:07 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 10:31 AM",
    Item: "Singari",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 2:35 PM",
    Item: "Amul Fresh Cream 1000g ",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "1",
    Wgt: "Food Item",
    Price: "230",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "040121",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 8:50 PM",
    Item: "Icying Butterscotch",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "1128",
    Wgt: "Food Item",
    Price: "700",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "340290",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 7:37 PM",
    Item: "Mung Sabhut",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "2000",
    Wgt: "Food Item",
    Price: "130",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "04-Nov-2025 8:54 PM",
    Item: "Maida",
    "Batch/Date of Manufacture": "11/4/2025",
    Natures: "14970",
    Wgt: "Food Item(Rasan)",
    Price: "35",
    ExpiryDays: "",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "110100",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 8:44 AM",
    Item: "Nimbu",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080550",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 8:44 AM",
    Item: "Arbi",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 1:12 PM",
    Item: "Kaccha Aloo",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "544",
    Wgt: "Vegetables (Kg)",
    Price: "58",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070190",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 8:44 AM",
    Item: "Kaccha Aam",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "170",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080450",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 8:44 AM",
    Item: "Karela",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:45 AM",
    Item: "Sakargandhi",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "3166",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "071420",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 8:44 AM",
    Item: "Sweet corn",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "3",
    Wgt: "Vegetables",
    Price: "25",
    ExpiryDays: "7",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "071040",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 8:44 AM",
    Item: "Bhindi",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 1:13 PM",
    Item: "Podhina",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "398",
    Wgt: "Vegetables (Kg)",
    Price: "200",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 8:04 PM",
    Item: "Chana dal",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "8593",
    Wgt: "Food Item",
    Price: "95",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071320",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 12:14 PM",
    Item: "Cookies Kaju",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "2",
    Wgt: "Bakery",
    Price: "180",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 12:14 PM",
    Item: "Cookies Pista",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "5",
    Wgt: "Bakery",
    Price: "160",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 12:20 PM",
    Item: "Cookies Plain",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "14.5",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "05-Nov-2025 10:23 AM",
    Item: "Dry Cake Chocolate",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "175",
    ExpiryDays: "7",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "05-Nov-2025 10:23 AM",
    Item: "Ragi Almonds Cookies ",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "8",
    Wgt: "Food Item",
    Price: "190",
    ExpiryDays: "35",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 11:12 AM",
    Item: "Choco Pastry",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "7",
    Wgt: "Food Item",
    Price: "65",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Desi Khand",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "9223",
    Wgt: "Food Item",
    Price: "66",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "170114",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 12:48 PM",
    Item: "Jeera Seed",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "340",
    Wgt: "Food Item",
    Price: "380",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "090931",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 1:15 PM",
    Item: "Spices Haldi",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "19.5",
    Wgt: "Food Item",
    Price: "42",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091030",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 6:24 PM",
    Item: "Salt Black",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "924",
    Wgt: "Food Item",
    Price: "60",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "250100",
    "GST %": "0",
  },
  {
    DateTime: "05-Nov-2025 2:57 PM",
    Item: "Dahi",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "68",
    Wgt: "Food Item",
    Price: "68",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040310",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:15 PM",
    Item: "Courier Charges and Packing charges",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "2523",
    Wgt: "Courier",
    Price: "1",
    ExpiryDays: "",
    Category: "Courier",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "996821",
    "GST %": "18",
  },
  {
    DateTime: "05-Nov-2025 9:31 PM",
    Item: "Kulcha Plain",
    "Batch/Date of Manufacture": "11/5/2025",
    Natures: "28",
    Wgt: "Food Item",
    Price: "20",
    ExpiryDays: "2",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 1:08 PM",
    Item: "Mirch",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "224",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "06-Nov-2025 8:59 AM",
    Item: "Nimbu",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080550",
    "GST %": "0",
  },
  {
    DateTime: "06-Nov-2025 8:59 AM",
    Item: "Kaccha Aam",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "170",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080450",
    "GST %": "0",
  },
  {
    DateTime: "06-Nov-2025 8:59 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 4:56 PM",
    Item: "ghiya",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "1566",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:58 PM",
    Item: "A2 Desi Ghee",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "11000",
    Wgt: "Food Item",
    Price: "1400",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040590",
    "GST %": "0",
  },
  {
    DateTime: "06-Nov-2025 10:31 AM",
    Item: "Jeera Seed",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "2000",
    Wgt: "Food Item",
    Price: "380",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "090931",
    "GST %": "5",
  },
  {
    DateTime: "06-Nov-2025 10:31 AM",
    Item: "Peanut Oil",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "495",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "151550",
    "GST %": "5",
  },
  {
    DateTime: "06-Nov-2025 10:31 AM",
    Item: "Cookies Plain",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "06-Nov-2025 10:31 AM",
    Item: "Ragi Plain Cookies ",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "160",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "06-Nov-2025 10:31 AM",
    Item: "Cookies Pista",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "160",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "07-Nov-2025 3:50 PM",
    Item: "Peanut namkeen",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "2700",
    Wgt: "Non Food Item",
    Price: "400",
    ExpiryDays: "",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Spices Kali Mirch",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "266",
    Wgt: "Food Item",
    Price: "1200",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090411",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Pista Plain",
    "Batch/Date of Manufacture": "11/6/2025",
    Natures: "300",
    Wgt: "Food Item(Rasan)",
    Price: "2200",
    ExpiryDays: "",
    Category: "Food Item(Rasan)",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "080252",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:08 PM",
    Item: "Dhaniya",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "-65",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 10:24 AM",
    Item: "Pineapple",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "-810",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080430",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 8:27 AM",
    Item: "Bhindi",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 8:27 AM",
    Item: "Mirch",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1500",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 8:27 AM",
    Item: "Nimbu",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080550",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 8:27 AM",
    Item: "Ber",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "2",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 12:35 PM",
    Item: "Naak",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1033",
    Wgt: "Vegetables (Kg)",
    Price: "160",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "999900",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 8:27 AM",
    Item: "Mosami",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 8:27 AM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "5500",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:45 AM",
    Item: "Baigan",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "164",
    Wgt: "Vegetables (Kg)",
    Price: "45",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 10:44 AM",
    Item: "Muli",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "826",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 8:27 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 9:41 AM",
    Item: "Nature Washing Powder",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "5",
    Wgt: "Non Food Item",
    Price: "120",
    ExpiryDays: "15",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Spices Aamchur",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "35",
    Wgt: "Food Item",
    Price: "52",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "07-Nov-2025 10:34 AM",
    Item: "MDH kasturi Methi",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "29",
    ExpiryDays: "270",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 11:19 AM",
    Item: "Kaju Full",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1500",
    Wgt: "Food Item",
    Price: "1080",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "080132",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Akhrot Griri",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1500",
    Wgt: "Food Item",
    Price: "1400",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "080232",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:20 PM",
    Item: "Makhana Big",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1750",
    Wgt: "Food Item(Rasan)",
    Price: "1600",
    ExpiryDays: "360",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "121299",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 10:34 AM",
    Item: "badam",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "5000",
    Wgt: "Food Item",
    Price: "1000",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "080212",
    "GST %": "0",
  },
  {
    DateTime: "08-Nov-2025 3:02 PM",
    Item: "Munakka ",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1800",
    Wgt: "Food Item",
    Price: "800",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "081320",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 10:34 AM",
    Item: "Sabut Dana Sache Moti",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "8500",
    Wgt: "Food Item(Rasan)",
    Price: "130",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100890",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 10:44 AM",
    Item: "Kashmiri Laal Mirch(Sabhut)",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "2000",
    Wgt: "Food Item",
    Price: "700",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090421",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "chocolate",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "26",
    Wgt: "Food Item",
    Price: "15",
    ExpiryDays: "20",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "180690",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 5:49 PM",
    Item: "Rai",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "2550",
    Wgt: "Food Item",
    Price: "100",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "120740",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 4:15 PM",
    Item: "Sarso Seed",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "120799",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 12:56 PM",
    Item: "Oats & Raisin Cookies   ",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1000",
    Wgt: "Bakery",
    Price: "200",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "07-Nov-2025 1:26 PM",
    Item: "Imli",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1000",
    Wgt: "Food Item",
    Price: "220",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:19 AM",
    Item: "Kismis",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "2338",
    Wgt: "Food Item",
    Price: "800",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "080620",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:35 PM",
    Item: "Mungfali Dana ",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "7772",
    Wgt: "Non Food Item",
    Price: "170",
    ExpiryDays: "60",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "120242",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 4:15 PM",
    Item: "Ajwine Seed",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1038",
    Wgt: "Food Item",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "090932",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 1:15 PM",
    Item: "Spices Dhaniya",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1320",
    Wgt: "Food Item",
    Price: "40",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "090920",
    "GST %": "5",
  },
  {
    DateTime: "07-Nov-2025 4:15 PM",
    Item: "White Till",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1000",
    Wgt: "Food Item",
    Price: "230",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "120740",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 4:15 PM",
    Item: "Hing Super",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "20",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Qty",
    HSN: "091011",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Pili Mirch Powder",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "500",
    Wgt: "Food Item(Rasan)",
    Price: "800",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090421",
    "GST %": "0",
  },
  {
    DateTime: "07-Nov-2025 4:15 PM",
    Item: "Choti Elaichi",
    "Batch/Date of Manufacture": "11/7/2025",
    Natures: "1000",
    Wgt: "Food Item",
    Price: "4000",
    ExpiryDays: "3650",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090831",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 12:52 PM",
    Item: "Cake Pops",
    "Batch/Date of Manufacture": "11/8/2025",
    Natures: "1",
    Wgt: "Bakery",
    Price: "30",
    ExpiryDays: "7",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 8:46 AM",
    Item: "Mosami",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "7500",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:40 PM",
    Item: "Kela(big)",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "-4",
    Wgt: "Vegetables",
    Price: "5",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "080390",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 8:46 AM",
    Item: "Sem",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 8:46 AM",
    Item: "Gawaar",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 6:03 PM",
    Item: "Parwal",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "232",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 10:49 AM",
    Item: "Kacha Papita",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "1974",
    Wgt: "Vegetables (Kg)",
    Price: "40",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 6:09 PM",
    Item: "Vedesi Kheera",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "2010",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070700",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 7:49 PM",
    Item: "Amla",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "838",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 10:49 AM",
    Item: "kachi Haldi",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "176",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 8:46 AM",
    Item: "Sweet corn",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "3",
    Wgt: "Vegetables",
    Price: "25",
    ExpiryDays: "7",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "071040",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 8:46 AM",
    Item: "Baigan",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "45",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:08 PM",
    Item: "Dhaniya",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "1604",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 11:37 AM",
    Item: "Bathuwa",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "1486",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:40 PM",
    Item: "Palak",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "1528",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 8:46 AM",
    Item: "Muli",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Gram Masala",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "7",
    Wgt: "Food Item",
    Price: "110",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091091",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 10:26 AM",
    Item: "Chana Masala",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "95",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091091",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 8:22 PM",
    Item: "Dry Cake",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "24",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "7",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 9:11 PM",
    Item: "Icying Vanilla",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "148",
    Wgt: "Food Item",
    Price: "550",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "21069099",
    "GST %": "18",
  },
  {
    DateTime: "10-Nov-2025 12:55 PM",
    Item: "Icying Choco Cake",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "770",
    Wgt: "Food Item",
    Price: "850",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "10-Nov-2025 12:44 PM",
    Item: "Cookies Coconut",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "8",
    Wgt: "Bakery",
    Price: "170",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "10-Nov-2025 1:24 PM",
    Item: "Honey Multi Flora 250g",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "5000",
    Wgt: "Food Item",
    Price: "1000",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040900",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 11:45 AM",
    Item: "Aloo",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "35427",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "10",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070190",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:20 PM",
    Item: "Pahadi Aloo",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "65228",
    Wgt: "Vegetables (Kg)",
    Price: "40",
    ExpiryDays: "10",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070190",
    "GST %": "0",
  },
  {
    DateTime: "10-Nov-2025 8:46 PM",
    Item: "Veg Hot Roll",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "5",
    Wgt: "Bakery",
    Price: "45",
    ExpiryDays: "2",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 5:10 PM",
    Item: "Murmure",
    "Batch/Date of Manufacture": "11/10/2025",
    Natures: "4212",
    Wgt: "Food Item(Rasan)",
    Price: "100",
    ExpiryDays: "",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "190410",
    "GST %": "12",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Chiku",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "-1690",
    Wgt: "Vegetables (Kg)",
    Price: "130",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 10:24 AM",
    Item: "Pineapple",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "904",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080430",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Kinnu",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "150",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Mirch",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Nimbu",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080550",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "Kela(big)",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "40",
    Wgt: "Vegetables",
    Price: "5",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "080390",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Papita",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "-2896",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080720",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Sakargandhi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "071420",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Karela",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:51 PM",
    Item: "Lobhiya Hara",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1204",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Bhindi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Kadu",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "6000",
    Wgt: "Vegetables (Kg)",
    Price: "30",
    ExpiryDays: "35",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Arbi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Kaccha Aam",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "170",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080450",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 6:19 PM",
    Item: "Buttha",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2948",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Muli",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Bathuwa",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Palak",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Gol Ghiya",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1876",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:20 PM",
    Item: "Gazar",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "22078",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070610",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "Amla",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 8:57 AM",
    Item: "kachi Haldi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "500",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 11:23 AM",
    Item: "Pizza Big",
    "Batch/Date of Manufacture": "1/1/1970",
    Natures: "6",
    Wgt: "Bakery",
    Price: "120",
    ExpiryDays: "NA",
    Category: "Bakery",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 9:23 AM",
    Item: "Cookies Ajwain",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "5.5",
    Wgt: "Bakery",
    Price: "145",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 5:11 PM",
    Item: "Cookies Jeera",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "3.5",
    Wgt: "Bakery",
    Price: "145",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 11:23 AM",
    Item: "Dry Cake",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "4",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "7",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Urad Sabhut",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "500",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071320",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 12:34 PM",
    Item: "Spices Haldi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "200",
    Wgt: "Food Item",
    Price: "42",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "091030",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 12:34 PM",
    Item: "Pili Mirch Powder",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "200",
    Wgt: "Food Item(Rasan)",
    Price: "800",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090421",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Poppy seeds",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "100",
    Wgt: "Rasan",
    Price: "3000",
    ExpiryDays: "180",
    Category: "Rasan",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "120740",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 9:51 AM",
    Item: "Chat masala",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "300",
    Wgt: "Food Item",
    Price: "700",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "21039030",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 4:56 PM",
    Item: "Paneer",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "404",
    Wgt: "Food Item",
    Price: "550",
    ExpiryDays: "4",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040610",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Milk",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "59870",
    Wgt: "Rasan",
    Price: "68",
    ExpiryDays: "3",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "040121",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "cocount Powder",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "902",
    Wgt: "Food Item",
    Price: "500",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "08011200",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Badi Elaichi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "52",
    Wgt: "Food Item(Rasan)",
    Price: "2000",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090831",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Chironji",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "99",
    Wgt: "Food Item(Rasan)",
    Price: "120",
    ExpiryDays: "180",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "080292",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 2:48 PM",
    Item: "chocolate",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "74",
    Wgt: "Food Item",
    Price: "15",
    ExpiryDays: "20",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "180690",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 2:48 PM",
    Item: "Dry fruit choclate",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "18",
    Wgt: "Food Item",
    Price: "30",
    ExpiryDays: "10",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "180690",
    "GST %": "18",
  },
  {
    DateTime: "11-Nov-2025 2:48 PM",
    Item: "Cake Pops",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "10",
    Wgt: "Bakery",
    Price: "30",
    ExpiryDays: "7",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Oil Yellow Mustard",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "4.5",
    Wgt: "Food Item",
    Price: "350",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "151490",
    "GST %": "5",
  },
  {
    DateTime: "12-Nov-2025 9:45 AM",
    Item: "Kamal Kakadi",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1599",
    Wgt: "Vegetables (Kg)",
    Price: "140",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:50 PM",
    Item: "Safal Matar",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1918",
    Wgt: "Vegetables (Kg)",
    Price: "120",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "071010",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:23 PM",
    Item: "Kathal",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "500",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "11-Nov-2025 5:25 PM",
    Item: "Buffalo Ghee",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "1750",
    Wgt: "Food Item",
    Price: "1000",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040590",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Suji",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: "27000",
    Wgt: "Food Item",
    Price: "70",
    ExpiryDays: "",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "110100",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:31 PM",
    Item: "Amrud",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "2644",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080440",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Dhaniya",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:14 PM",
    Item: "Matar",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "1868",
    Wgt: "Vegetables (Kg)",
    Price: "140",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070810",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Beens",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "433",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "Chiku",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "2990",
    Wgt: "Vegetables (Kg)",
    Price: "130",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "Apple",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "2088",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080810",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:08 PM",
    Item: "Papita",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "552",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080720",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "1500",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Gol Ghiya",
    "Batch/Date of Manufacture": "11/12/2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Gazar",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "7500",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070610",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Sem",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Parwal",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Kamal Kakadi",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "140",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:14 PM",
    Item: "Patta Gobhi",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "3086",
    Wgt: "Vegetables (Kg)",
    Price: "40",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070490",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Muli",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Methi",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "Palak",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 8:51 AM",
    Item: "ghiya",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 9:39 AM",
    Item: "Murmura Namkeen",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "13",
    Wgt: "Food Item",
    Price: "90",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "12-Nov-2025 9:39 AM",
    Item: "Soda Sikanji 300ML",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "20",
    Wgt: "Food Item",
    Price: "30",
    ExpiryDays: "20",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "220290",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 9:39 AM",
    Item: "Dry Cake",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "20",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "7",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "12-Nov-2025 9:39 AM",
    Item: "Cookies Plain",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "12-Nov-2025 9:39 AM",
    Item: "Oats Plain Cookies ",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "165",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 1:25 PM",
    Item: "Rajma Chitra",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "4044",
    Wgt: "Food Item",
    Price: "158",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 9:58 AM",
    Item: "Sabhut Dhaniya Seeds",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "1500",
    Wgt: "Food Item",
    Price: "180",
    ExpiryDays: "120",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090921",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:15 PM",
    Item: "Javitri",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "80",
    Wgt: "Rasan",
    Price: "3000",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "0",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:15 PM",
    Item: "Star",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "50",
    Wgt: "Rasan",
    Price: "1000",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "0",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:15 PM",
    Item: "Koyala",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "10",
    Wgt: "Non Food Item",
    Price: "40",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "270111",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:15 PM",
    Item: "Lakdi",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "20",
    Wgt: "Non Food Item",
    Price: "20",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "440110",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:03 PM",
    Item: "Kathal",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 9:52 AM",
    Item: "Kathi Roll",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "20",
    Wgt: "Bakery",
    Price: "30",
    ExpiryDays: "5",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "21069099",
    "GST %": "12",
  },
  {
    DateTime: "12-Nov-2025 12:03 PM",
    Item: "Baby Corn",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "500",
    Wgt: "Vegetables",
    Price: "70",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 11:48 AM",
    Item: "Parmal Rice",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "500",
    Wgt: "Rasan",
    Price: "40",
    ExpiryDays: "720",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100630",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:23 PM",
    Item: "Pahadi tamatar",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "4598",
    Wgt: "Vegetables (Kg)",
    Price: "40",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070200",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 12:40 PM",
    Item: "Aloo Tikki Chat",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "30",
    Wgt: "Food Item",
    Price: "35",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "210690",
    "GST %": "5",
  },
  {
    DateTime: "12-Nov-2025 12:40 PM",
    Item: "Coffee",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "33",
    Wgt: "Food Item",
    Price: "30",
    ExpiryDays: "5",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "090121",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 12:20 PM",
    Item: "Tamatar",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "-746",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070200",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 9:52 AM",
    Item: "Choco Mad Pastry",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "11",
    Wgt: "Food Item",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 2:19 PM",
    Item: "Alum ",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "3",
    Wgt: "Rasan",
    Price: "20",
    ExpiryDays: "NA",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "0",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 6:03 PM",
    Item: "Whole Wheet Flour(MP)",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "16994",
    Wgt: "Food Item",
    Price: "45",
    ExpiryDays: "15",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "110100",
    "GST %": "0",
  },
  {
    DateTime: "12-Nov-2025 5:36 PM",
    Item: "Origano",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "100",
    Wgt: "Food Item",
    Price: "500",
    ExpiryDays: "360",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "091099",
    "GST %": "5",
  },
  {
    DateTime: "12-Nov-2025 5:52 PM",
    Item: "chilli flakes",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "75",
    Wgt: "Rasan",
    Price: "400",
    ExpiryDays: "365",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "0",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 1:13 PM",
    Item: "Pista Salty",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "1900",
    Wgt: "Food Item",
    Price: "1500",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "080252",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:15 PM",
    Item: "Enzo All In One Liquid 2L",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "9",
    Wgt: "Rasan",
    Price: "185",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340220",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 8:37 PM",
    Item: "Godrej Feb 3.2L",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "320",
    ExpiryDays: "480",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "12-Nov-2025 9:10 PM",
    Item: "Organic Besan with fiber",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: "2000",
    Wgt: "Food Item",
    Price: "130",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "110629",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Chiku",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "130",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Dragon Fruit",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "3",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:12 AM",
    Item: "Sardha",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "985",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080810",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Pineapple",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "3300",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080430",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Kela(big)",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "60",
    Wgt: "Vegetables",
    Price: "5",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "080390",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Papita",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "10000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080720",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Amrud",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080440",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Mosami",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Orange Medium",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "-672",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:35 PM",
    Item: "Angur",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1342",
    Wgt: "Vegetables (Kg)",
    Price: "280",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080610",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Bhindi",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "75",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Gazar",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070610",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Matar",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "140",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070810",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:40 PM",
    Item: "Chakundar",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1658",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070620",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:45 AM",
    Item: "Shimla",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "636",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Beens",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070890",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Kaccha Kela",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "490300",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:40 PM",
    Item: "Orange Gazar",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1429",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070610",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Vedesi Kheera",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070700",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Buttha",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070990",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Latus",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "350",
    Wgt: "Vegetables (Kg)",
    Price: "250",
    ExpiryDays: "NA",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070511",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "Brokali",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "178",
    Wgt: "Vegetables (Kg)",
    Price: "300",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070410",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Red Yellow mirch",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "170",
    Wgt: "Vegetables (Kg)",
    Price: "250",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Baigan",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "45",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Dhaniya",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "Gobhi",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "9296",
    Wgt: "Vegetables (Kg)",
    Price: "45",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070410",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Muli",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Bathuwa",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "90",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 8:55 AM",
    Item: "Palak",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Rice full",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "12000",
    Wgt: "Food Item",
    Price: "110",
    ExpiryDays: "180",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "100630",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Urad Sabhut",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "3000",
    Wgt: "Food Item",
    Price: "140",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071320",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Fruit Cake",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1",
    Wgt: "Bakery",
    Price: "160",
    ExpiryDays: "7",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "19059090",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 8:21 PM",
    Item: "Organic Besan ",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1200",
    Wgt: "Food Item",
    Price: "130",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "110629",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Arhar Dal",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "4000",
    Wgt: "Food Item",
    Price: "145",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071310",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Amul Cream 250g ",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "2",
    Wgt: "Food Item",
    Price: "68",
    ExpiryDays: "60",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "040121",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Desi Khand",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "50000",
    Wgt: "Food Item",
    Price: "66",
    ExpiryDays: "365",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "170114",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Sabhut Kali Mirch",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1000",
    Wgt: "Food Item(Rasan)",
    Price: "1000",
    ExpiryDays: "NA",
    Category: "Food Item(Rasan)",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "090411",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Pitambari Shining",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1",
    Wgt: "Rasan",
    Price: "26",
    ExpiryDays: "760",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Exo Anti Bacterial 250gm",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "31",
    ExpiryDays: "365",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340510",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Cookies Kaju",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "8",
    Wgt: "Bakery",
    Price: "180",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 10:24 AM",
    Item: "Ragi Kaju Cookies ",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "8",
    Wgt: "Bakery",
    Price: "190",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 12:13 PM",
    Item: "Borosil opal Container 400ML",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "6",
    Wgt: "Rasan",
    Price: "120",
    ExpiryDays: "1100",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "701310",
    "GST %": "18",
  },
  {
    DateTime: "13-Nov-2025 12:13 PM",
    Item: "Sanifash Toilet Cleaner 520ML",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "5",
    Wgt: "Rasan",
    Price: "230",
    ExpiryDays: "480",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 12:52 PM",
    Item: "Sahi Toast Sweet",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "346",
    Wgt: "Food Item",
    Price: "450",
    ExpiryDays: "7",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 1:16 PM",
    Item: "Chuhare",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "500",
    Wgt: "Food Item",
    Price: "400",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "081320",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 11:10 AM",
    Item: "Khajoor",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "-1",
    Wgt: "Vegetables",
    Price: "180",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "080410",
    "GST %": "0",
  },
  {
    DateTime: "13-Nov-2025 6:19 PM",
    Item: "Sauce Tomato Ketchup",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "1630",
    Wgt: "Food Item",
    Price: "220",
    ExpiryDays: "7",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "210320",
    "GST %": "12",
  },
  {
    DateTime: "13-Nov-2025 8:54 PM",
    Item: "Gud",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "10000",
    Wgt: "Food Item",
    Price: "80",
    ExpiryDays: "30",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "170114",
    "GST %": "5",
  },
  {
    DateTime: "13-Nov-2025 8:54 PM",
    Item: "Shakkar",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: "10000",
    Wgt: "Food Item",
    Price: "75",
    ExpiryDays: "30",
    Category: "Food Item",
    ProductType: "Non-Inventory",
    Type: "Wgt",
    HSN: "170114",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 1:40 PM",
    Item: "Tamatar",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "20267",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070200",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Palak",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070970",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Muli",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "2500",
    Wgt: "Vegetables (Kg)",
    Price: "35",
    ExpiryDays: "4",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070993",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Gobhi",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "45",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070410",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:20 PM",
    Item: "chapankadu",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "4806",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "999900",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Orange Gazar",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "5000",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070610",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Matar",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "140",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070810",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Red Yellow mirch",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "500",
    Wgt: "Vegetables (Kg)",
    Price: "250",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Brokali",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "500",
    Wgt: "Vegetables (Kg)",
    Price: "300",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070410",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Vedesi Kheera",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "2000",
    Wgt: "Vegetables (Kg)",
    Price: "50",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070700",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:13 PM",
    Item: "zucchini",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "2874",
    Wgt: "Vegetables (Kg)",
    Price: "60",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Apple",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "7000",
    Wgt: "Vegetables (Kg)",
    Price: "80",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080810",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:40 PM",
    Item: "kala Angur",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "1",
    Wgt: "Vegetables",
    Price: "180",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "080610",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Khajoor",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "2",
    Wgt: "Vegetables",
    Price: "180",
    ExpiryDays: "",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "080410",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:35 PM",
    Item: "Giri Gola",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "6",
    Wgt: "Vegetables",
    Price: "70",
    ExpiryDays: "NA",
    Category: "Vegetables",
    ProductType: "non-Inventory",
    Type: "Qty",
    HSN: "170490",
    "GST %": "12",
  },
  {
    DateTime: "14-Nov-2025 1:15 PM",
    Item: "Ramfal",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "5150",
    Wgt: "Vegetables (Kg)",
    Price: "170",
    ExpiryDays: "365",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "081090",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 1:15 PM",
    Item: "Orange Medium",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "2840",
    Wgt: "Vegetables (Kg)",
    Price: "100",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080510",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Angur",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "1000",
    Wgt: "Vegetables (Kg)",
    Price: "280",
    ExpiryDays: "",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "080610",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 12:48 PM",
    Item: "Adrak",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "1760",
    Wgt: "Vegetables (Kg)",
    Price: "130",
    ExpiryDays: "7",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "091010",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:33 AM",
    Item: "Shimla",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "3000",
    Wgt: "Vegetables (Kg)",
    Price: "70",
    ExpiryDays: "5",
    Category: "Vegetables (Kg)",
    ProductType: "non-Inventory",
    Type: "Wgt",
    HSN: "070999",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 9:37 AM",
    Item: "Cheese",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "500",
    Wgt: "Food Item",
    Price: "750",
    ExpiryDays: "10",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "040690",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 10:25 AM",
    Item: "Rusk",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "70",
    ExpiryDays: "20",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 9:47 AM",
    Item: "Cookies Elaichi",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "7",
    Wgt: "Bakery",
    Price: "150",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 9:47 AM",
    Item: "Oats & Raisin Cookies   ",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "8",
    Wgt: "Bakery",
    Price: "200",
    ExpiryDays: "35",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190531",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 9:47 AM",
    Item: "Fruit Cake",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "5",
    Wgt: "Bakery",
    Price: "160",
    ExpiryDays: "7",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "19059090",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 9:47 AM",
    Item: "Choco Pastry",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "16",
    Wgt: "Food Item",
    Price: "65",
    ExpiryDays: "NA",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "19053190",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 2:11 PM",
    Item: "Oil Black Mustard",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "27",
    Wgt: "Food Item",
    Price: "285",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "151490",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 10:05 AM",
    Item: "Oil Yellow Mustard",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "10",
    Wgt: "Food Item",
    Price: "350",
    ExpiryDays: "90",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "151490",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Soap Rose",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "1",
    Wgt: "Non Food Item",
    Price: "60",
    ExpiryDays: "30",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "340111",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 10:05 AM",
    Item: "Sanifash Toilet Cleaner 520ML",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "5",
    Wgt: "Rasan",
    Price: "230",
    ExpiryDays: "480",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 10:05 AM",
    Item: "Mung Duli",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "3000",
    Wgt: "Food Item",
    Price: "130",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 10:05 AM",
    Item: "Dry fruit choclate",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "18",
    Wgt: "Food Item",
    Price: "30",
    ExpiryDays: "10",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "180690",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 10:05 AM",
    Item: "patanjali Aloevera kesh kanti sese",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "10",
    Wgt: "Non Food Item(Toilet)",
    Price: "1",
    ExpiryDays: "180",
    Category: "Non Food Item(Toilet)",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "330510",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 12:52 PM",
    Item: "Jar Cake",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "4",
    Wgt: "Bakery",
    Price: "65",
    ExpiryDays: "2",
    Category: "Bakery",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "190590",
    "GST %": "5",
  },
  {
    DateTime: "14-Nov-2025 1:51 PM",
    Item: "Mung Chilka",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "3558",
    Wgt: "Food Item",
    Price: "130",
    ExpiryDays: "240",
    Category: "Food Item",
    ProductType: "Inventory-tracked",
    Type: "Wgt",
    HSN: "071331",
    "GST %": "0",
  },
  {
    DateTime: "14-Nov-2025 2:33 PM",
    Item: "Godrej Feb 1L",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "4",
    Wgt: "Rasan",
    Price: "98",
    ExpiryDays: "480",
    Category: "Rasan",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 2:19 PM",
    Item: "Dettol Antiseptic Liquid Refill 650ML",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "109",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "380894",
    "GST %": "18",
  },
  {
    DateTime: "14-Nov-2025 2:24 PM",
    Item: "Butter Paper 1kg",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: "4",
    Wgt: "Non Food Item",
    Price: "220",
    ExpiryDays: "NA",
    Category: "Non Food Item",
    ProductType: "Inventory-tracked",
    Type: "Qty",
    HSN: "482320",
    "GST %": "12",
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Pizza Mini Pan",
    "Batch/Date of Manufacture": "11/11/2025",
    Natures: 10,
    Price: 50,
    ExpiryDays: 2,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Grilled Sandwich",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: 8,
    Price: 30,
    ExpiryDays: 1,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Bread Whole Wheat",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: 1.6,
    Price: 48,
    ExpiryDays: 3,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Chaumeen Full Plate",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: 53.6,
    Price: 80,
    ExpiryDays: 5,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Chaumeen Half Plate",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: 100.5,
    Price: 50,
    ExpiryDays: 5,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Gol Gappe Chaat",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: 7,
    Price: 35,
    ExpiryDays: 7,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Gol Gappe Pani",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: 7,
    Price: 30,
    ExpiryDays: 7,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Pastry",
    "Batch/Date of Manufacture": "12-Nov-2025",
    Natures: 15,
    Price: 55,
    ExpiryDays: 3,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Pizza Bun",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: 11,
    Price: 45,
    ExpiryDays: 2,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Burger Veggie",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: 11,
    Price: 40,
    ExpiryDays: 1,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Burger Veggie Cheese",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: 11,
    Price: 50,
    ExpiryDays: 1,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Bun Plain Row",
    "Batch/Date of Manufacture": "13-Nov-2025",
    Natures: 11,
    Price: 12.5,
    ExpiryDays: 3,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Samosa Chaat",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: 7,
    Price: 35,
    ExpiryDays: 2,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Samosa Row",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: 7,
    Price: 25,
    ExpiryDays: 2,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
  {
    DateTime: "14-11-2025 2:48:36 PM",
    Item: "Pastry",
    "Batch/Date of Manufacture": "14-Nov-2025",
    Natures: 32,
    Price: 55,
    ExpiryDays: 3,
    Category: "Bakery",
    ProductType: "Dependent-item",
    Type: "Qty",
    HSN: "0000",
    "GST %": 0,
  },
];

//#region Live Search Method
function callFilterLiveSearchList(
  inputCtrlId,
  clearBtnCtrlId,
  ulListId,
  callback,
) {
  const inputCtrl = document.getElementById(inputCtrlId);
  const ulList = document.getElementById(ulListId);
  const clearBtn = document.getElementById(clearBtnCtrlId);
  const input = inputCtrl.value.toLowerCase();
  const items = ulList.getElementsByTagName("li");
  let hasVisibleItems = false;

  for (const item of items) {
    const liveSearchValue = item.textContent.toLowerCase();
    if (liveSearchValue.includes(input)) {
      item.style.display = ""; // Show the item
      hasVisibleItems = true;
      item.onclick = function () {
        if (clearBtn) clearBtn.style.display = "block";
        callSetupLiveSearchClearableInput(
          inputCtrlId,
          clearBtnCtrlId,
          callback,
        );
        inputCtrl.value = item.textContent; // Set input value to selected item
        ulList.style.display = "none"; // Hide list after selection
        hasVisibleItems = false;
        if (callback) callback(item.textContent); // Call the callback with the selected text
      };
    } else {
      item.style.display = "none"; // Hide the item
    }
  }

  ulList.style.display = hasVisibleItems ? "block" : "none"; // Show/hide the list based on visible items
  if (clearBtn) clearBtn.style.display = input ? "block" : "none";
  callSetupLiveSearchClearableInput(inputCtrlId, clearBtnCtrlId, callback);
}

function callHideLiveSearchOnClick(inputCtrlId, clearBtnCtrlId, ulListId) {
  document.addEventListener("click", function (event) {
    const ulList = document.getElementById(ulListId);
    const inputCtrl = document.getElementById(inputCtrlId);

    // Check if the click is outside the input and list
    if (event.target !== inputCtrl && !ulList.contains(event.target)) {
      ulList.style.display = "none"; // Hide the list
    }
  });
}

function callSetupLiveSearchClearableInput(
  liveSearchinputId,
  liveSearchClearBtnId,
  callback,
) {
  const input = document.getElementById(liveSearchinputId);
  const clearBtn = document.getElementById(liveSearchClearBtnId);

  if (!input || !clearBtn) {
    console.error("Invalid input or clear button ID");
    return;
  }

  input.addEventListener("input", function () {
    clearBtn.style.display = this.value ? "block" : "none";
  });

  clearBtn.addEventListener("click", function () {
    input.value = "";
    clearBtn.style.display = "none";
    input.focus();

    // Notify consuming page that input has been cleared
    if (callback) callback("");
  });
}

function setupLiveSearch(inputCtrlId, clearBtnCtrlId, ulListId, callback) {
  const inputCtrl = document.getElementById(inputCtrlId);

  inputCtrl.addEventListener("keyup", function (event) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      (event.key.length !== 1 &&
        event.key !== "Backspace" &&
        event.key !== "Delete")
    ) {
      return;
    }

    callFilterLiveSearchList(
      inputCtrlId,
      clearBtnCtrlId,
      ulListId,
      function (selectedText) {
        // Call the callback to handle the selected text based on input type
        if (callback) callback(selectedText);
      },
    );
  });

  // Click event to toggle the dropdown list
  inputCtrl.addEventListener("click", function () {
    callFilterLiveSearchList(
      inputCtrlId,
      clearBtnCtrlId,
      ulListId,
      function (selectedText) {
        // Call the callback to handle the selected text based on input type
        if (callback) callback(selectedText);
      },
    );
  });

  // Call the generic function to handle hiding the dropdown
  callHideLiveSearchOnClick(inputCtrlId, clearBtnCtrlId, ulListId);
}

function initializedLiveSearchControl(
  inputCtrlId,
  clearBtnCtrlId,
  ulListId,
  responseArray,
) {
  const inputCtrl = document.getElementById(inputCtrlId);
  const ulList = document.getElementById(ulListId);

  ulList.innerHTML = "";
  responseArray?.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    li.onclick = () => {
      inputCtrl.value = item;
      ulList.style.display = "none";
      callSetupLiveSearchClearableInput(inputCtrlId, clearBtnCtrlId, callback);
    };
    ulList.appendChild(li);
  });
}
//#region END Live Search Method
