const adminContainerKey = "adminContainer";
let selectedCustomerName = "";
let selectedItem = "";
let selectedItems = [];
let isCustomerManuallyAdded = false;
let isSaleSaveInProgress = false;
let isSaleSyncInProgress = false;
let itemArray = [];
let stockItemDataList = [];
let selectedUserObj = {};
let inputDataForSale = [];
let unitType = "wgt";
const pendingSalesSyncChannel =
  typeof BroadcastChannel === "function"
    ? new BroadcastChannel("nkd-pending-sales-sync")
    : null;

pendingSalesSyncChannel?.addEventListener("message", (event) => {
  if (event.data === "pending-sales-changed") {
    updatePendingSalesSyncNotice();
  }
});

function notifyPendingSalesChanged() {
  pendingSalesSyncChannel?.postMessage("pending-sales-changed");
}

setupKeyPressHandler("adminSale", "addItemInBillBtn", ["s", "S"], {
  ctrl: true,
});

setupKeyPressHandler("adminProduction", "productionInputBtn", ["p"], {
  ctrl: true,
});

document.addEventListener("DOMContentLoaded", function () {
  
  setupLiveSearch(
    "adminCustName",
    "adminCustNameClrBtn",
    "adminCustNameULList",
    function (selectedText) {
      if (selectedText) {
        selectedUserObj = userDataArr.find(
          (item) => item.name === selectedText.trim(),
        );

        selectedCustomerName = selectedText;
        if (selectedUserObj?.schemeDiscount > 0) {
          const discountDiv = document.getElementById("customerDiscountInfo");
          discountDiv.innerText = `🎉 Applicable Discount: ${selectedUserObj.schemeDiscount} %`;
          discountDiv.style.display = "block";
        } else {
          const discountDiv = document.getElementById("customerDiscountInfo");
          discountDiv.innerText = "";
          discountDiv.style.display = "None";
        }
        focusSaleField("adminItemInput");
      } else {
        selectedUserObj = {};
      }
    },
  );

  setupLiveSearch(
    "adminItemInput",
    "adminItemInputClrBtn",
    "adminItemInputULList",
    function (selectedText) {
      if (selectedText) {
        selectedItem = selectedText;
        focusSaleField("adminQuantityInput");
      } else {
        selectedItem = "";
      }
      updateSaleItemPreview();
    },
  );

  updatePendingSalesSyncNotice();
});

function initializedCustomerList(data) {
  data.unshift("General Customer");
  data.push("Promotional Customer");
  data.push("Testing Customer");
  data.push("Obsolete Item");
  initializedLiveSearchControl(
    "adminCustName",
    "adminCustNameClrBtn",
    "adminCustNameULList",
    data,
  );
}

function preprocessItemData(data) {
  const aggregatedData = {};
  let productIdCounter = 1;

  data.forEach((row) => {
    const itemPrice = formatNumber(row["Price"] || "0");
    const hsnNo = row["HSN"] || "";
    const gstPercentage = formatNumber(row["GST %"] || "0");
    const adminStockKey = `${row["Item"]}_${row["Category"]}`;

    if (!aggregatedData[adminStockKey]) {
      aggregatedData[adminStockKey] = {
        id: productIdCounter++,
        item: row["Item"],
        category: row["Category"],
        price: itemPrice,
        type: row?.Type,
        hsnNo: hsnNo,
        gstPercentage: gstPercentage,
      };
    }
  });

  return Object.values(aggregatedData);
}

async function initializedItemList() {
  stockItemDataList = preprocessItemData(await populateStock());
  itemArray = stockItemDataList.map((row) => `${row.item} - ${row.price}`);

  if (itemArray) {
    initializedItemListLiveSearchControl(itemArray);
  }
}

async function reInitializedItemList() {
  stockItemDataList = preprocessItemData(await populateStock(true));
  itemArray = stockItemDataList.map((row) => `${row.item} - ${row.price}`);
  initializedItemListLiveSearchControl(itemArray);
}

function initializedItemListLiveSearchControl(itemArray) {
  initializedLiveSearchControl(
    "adminItemInput",
    "adminItemInputClrBtn",
    "adminItemInputULList",
    itemArray,
  );
  decorateItemSearchList();
}

function validateItemInputLiveSearch() {
  const adminSkNameCtrl = document.getElementById("adminItemInput");
  const input = adminSkNameCtrl.value;
  if (!selectedItem || selectedItem !== input) {
    SHOW_ERROR_POPUP("Please select Item from the list.");
    return false; // Validation failed
  }
  return true; // Validation successful
}

function customValidateCustomerInputLiveSearch() {
  if (isCustomerManuallyAdded) {
    return true;
  } else {
    const adminSkNameCtrl = document.getElementById("adminCustName");
    const input = adminSkNameCtrl.value;
    if (!selectedCustomerName || selectedCustomerName !== input) {
      SHOW_ERROR_POPUP("Please select Customer from the list.");
      return false; // Validation failed
    }
    return true; // Validation successful
  }
}

function addItemInBill() {
  if (!customValidateCustomerInputLiveSearch()) return;
  if (!validateItemInputLiveSearch()) return;

  let adminItemInputCtrl = document.getElementById("adminItemInput");
  let adminQtyInputCtrl = document.getElementById("adminQuantityInput");
  let adminDisInputCtrl = document.getElementById("adminDisInput");

  const selectedItem = adminItemInputCtrl.value;
  const parsedItem = parseSaleItemText(selectedItem);
  const itemQty = Number(adminQtyInputCtrl.value);
  const discount = Number(adminDisInputCtrl.value);
  const itemName = parsedItem?.name || "";
  const itemPrice = parsedItem?.price;

  if (!parsedItem || !itemName || !Number.isFinite(itemPrice)) {
    SHOW_ERROR_POPUP("Please select a valid product.");
    return;
  }

  if (!itemQty || isNaN(itemQty) || Number(itemQty) === 0) {
    SHOW_ERROR_POPUP("Please enter a valid quantity.");
    return;
  }

  const itemData = stockItemDataList.find(
    (data) => data.item.trim().toLowerCase() === itemName.trim().toLowerCase(),
  );

  if (!itemData) {
    SHOW_ERROR_POPUP("Item data not found. Please check the item name.");
    return;
  }

  let adjustedPrice = itemPrice;

  if (
    itemData.type.toString().toLowerCase() === unitType.toString().toLowerCase()
  ) {
    adjustedPrice = itemPrice / 1000;
  }

  const itemTotal = adjustedPrice * itemQty;
  const discountAmount = (itemTotal * discount) / 100;
  const schemeDiscountPercentage =
    selectedUserObj?.schemeDiscount > 0 && itemData?.category === "Bakery"
      ? selectedUserObj.schemeDiscount
      : 0;
  const schemeDiscountAmount = (itemTotal * schemeDiscountPercentage) / 100;
  const finalTotal = itemTotal - discountAmount - schemeDiscountAmount;

  const uniqueKey = `${itemName}`;
  const existingItem = selectedItems.find(
    (item) => item.key.trim() === uniqueKey.trim(),
  );

  if (existingItem) {
    existingItem.quantity += itemQty;
    existingItem.discount = discount;
    existingItem.discountAmount =
      (existingItem.discountAmount || 0) + discountAmount;
    existingItem.schemeDiscount =
      schemeDiscountPercentage || existingItem.schemeDiscount || 0;
    existingItem.schemeDiscountAmount =
      (existingItem.schemeDiscountAmount || 0) + schemeDiscountAmount;

    // Recalculate final total
    existingItem.total =
      existingItem.total +
      finalTotal -
      existingItem.discountAmount -
      existingItem.schemeDiscountAmount;

    const row = document.getElementById(`row-${uniqueKey}`);
    row.innerHTML = `
      <td>
        <img src="https://i.postimg.cc/cJZRzYzT/delete-Icon.png" alt="Delete" onclick="deleteSaleRow('${uniqueKey}')" 
        style="cursor: pointer; width: 20px; height: 20px;">
      </td>
      <td>${itemName}</td>
      <td>${existingItem.quantity}</td>
      <td>₹${itemPrice.toFixed(2)}</td>
      <td>${discount}%</td>
      <td>${existingItem.schemeDiscount || 0}%</td>
      <td>₹${existingItem.total.toFixed(2)}</td>
    `;
  } else {
    const newItem = {
      key: uniqueKey,
      name: itemName,
      price: itemPrice,
      quantity: itemQty,
      discount: discount,
      discountAmount: discountAmount,
      schemeDiscount: schemeDiscountPercentage,
      schemeDiscountAmount: schemeDiscountAmount,
      total: finalTotal,
      category: itemData.category,
      type: itemData.type,
    };
    selectedItems.push(newItem);

    const tableBody = document.getElementById("adSaleTableTBody");
    const row = document.createElement("tr");
    row.id = `row-${uniqueKey}`;
    row.innerHTML = `
      <td>
        <img src="https://i.postimg.cc/cJZRzYzT/delete-Icon.png" alt="Delete" onclick="deleteSaleRow('${uniqueKey}')" 
        style="cursor: pointer; width: 20px; height: 20px;">
      </td>
      <td>${itemName}</td>
      <td>${itemQty}</td>
      <td>₹${itemPrice.toFixed(2)}</td>
      <td>${discount}%</td>
      <td>${schemeDiscountPercentage}%</td>
      <td>₹${finalTotal.toFixed(2)}</td>
    `;
    tableBody.appendChild(row);
  }

  adminItemInputCtrl.value = "";
  document.getElementById("adminItemInputClrBtn").style.display = "none";
  document.getElementById("adminItemInputULList").style.display = "none";
  adminQtyInputCtrl.value = "";
  adminDisInputCtrl.value = "";

  updateFinalTotal();
  updateSaleItemPreview();
  focusSaleField("adminItemInput");
}

function addNewUserButtonClick() {
  const adminSkNameCtrl = document.getElementById("adminCustName");
  const input = adminSkNameCtrl.value;
  if (selectedCustomerName === input && input !== "") {
    SHOW_SUCCESS_POPUP("User already there, thank you!");
  } else if (
    (!selectedCustomerName || selectedCustomerName !== input) &&
    input !== ""
  ) {
    SHOW_CONFIRMATION_POPUP("Do you want to add a new user?", addNewUser);
  } else {
    SHOW_ERROR_POPUP("Something went wrong!");
  }
}

function addNewUser() {
  const adminCustNameCtrl = document.getElementById("adminCustName");
  if (adminCustNameCtrl?.value) {
    SHOW_SPECIFIC_DIV("newUserContainer");
    const newUserTxtBoxCtrl = document.getElementById("newUserTxtBox");
    newUserTxtBoxCtrl.value = adminCustNameCtrl?.value;
  } else {
    SHOW_ERROR_POPUP("Please Enter Some Value");
  }
}

function deleteSaleRow(itemName) {
  const itemIndex = selectedItems.findIndex(
    (item) => item.key?.trim() === itemName?.trim(),
  );

  if (itemIndex !== -1) {
    selectedItems.splice(itemIndex, 1);
  }

  // Remove the corresponding row from the table
  const row = document.getElementById(`row-${itemName}`);
  if (row) {
    row.remove();
  }

  updateFinalTotal();
}

function updateFinalTotal() {
  let totalCostDisplay = document.getElementById("totalCost");
  const finalTotal = selectedItems.reduce((sum, item) => sum + item.total, 0);
  totalCostDisplay.textContent = `₹${finalTotal.toFixed(2)}`;
  // replay the "bump" animation on every change
  totalCostDisplay.classList.remove("is-bumped");
  void totalCostDisplay.offsetWidth;
  totalCostDisplay.classList.add("is-bumped");
  updateSaleCartMeta();
}

// Item count badge and empty-cart state on the sale screen
function updateSaleCartMeta() {
  const count = selectedItems.length;
  const countBadge = document.getElementById("adSaleItemCount");
  if (countBadge) {
    countBadge.textContent = `${count} ${count === 1 ? "item" : "items"}`;
  }
  document.getElementById("saleCart")?.classList.toggle("is-empty", !count);
}

//#region Sale screen helpers: item preview, keyboard flow

// Only jump focus on desktop; on phones it would pop the keyboard up
function focusSaleField(id) {
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    document.getElementById(id)?.focus();
  }
}

// Item list entries look like "Name - price"
function parseSaleItemText(text) {
  const match = /^(.*)( - )([^-]+)$/.exec(text || "");
  if (!match) return null;
  const name = match[1].trim();
  const itemData = stockItemDataList.find(
    (data) => data.item.trim().toLowerCase() === name.toLowerCase(),
  );
  return {
    parts: match.slice(1),
    name: name,
    price: Number(match[3]),
    isWeight:
      itemData?.type?.toString().toLowerCase() ===
      unitType.toString().toLowerCase(),
  };
}

// Keep the search text unchanged while styling the item name and price.
function decorateItemSearchList() {
  document.querySelectorAll("#adminItemInputULList li").forEach((li) => {
    const item = parseSaleItemText(li.textContent);
    if (!item) return;
    const unit = item.isWeight ? "kg" : "pc";
    const classes = ["ls-name", "ls-sep", "ls-chip ls-chip--price"];
    li.textContent = "";
    item.parts.forEach((part, index) => {
      const span = document.createElement("span");
      span.className = classes[index];
      span.textContent = part;
      span.dataset.unit = unit;
      li.appendChild(span);
    });
  });
}

function updateSaleItemPreview() {
  const preview = document.getElementById("saleItemPreview");
  if (!preview) return;
  const itemInput = document.getElementById("adminItemInput");
  const unitLabel = document.getElementById("adminQtyUnit");
  const item =
    selectedItem && selectedItem === itemInput.value
      ? parseSaleItemText(selectedItem)
      : null;

  if (!item) {
    preview.classList.remove("is-visible", "is-over");
    unitLabel.textContent = "";
    return;
  }

  const qtyUnit = item.isWeight ? "g" : "pcs";
  const qty = Number(document.getElementById("adminQuantityInput").value) || 0;
  const discount = Number(document.getElementById("adminDisInput").value) || 0;
  const unitPrice = item.isWeight ? item.price / 1000 : item.price;
  const lineTotal = unitPrice * qty * (1 - discount / 100);

  unitLabel.textContent = qtyUnit;
  document.getElementById("saleItemPreviewName").textContent = item.name;
  document.getElementById("saleItemPreviewMeta").textContent =
    `₹${item.price}/${item.isWeight ? "kg" : "pc"}`;

  let totalText = "Enter quantity";
  if (qty) {
    totalText = `${qty} ${qtyUnit} = ₹${lineTotal.toFixed(2)}`;
    if (discount) totalText += ` (−${discount}%)`;
  }
  document.getElementById("saleItemPreviewTotal").textContent = totalText;
  preview.classList.remove("is-over");
  preview.classList.add("is-visible");
}

document.addEventListener("DOMContentLoaded", function () {
  const saleScreen = document.getElementById("adminSale");
  if (!saleScreen) return;

  const today = document.getElementById("saleToday");
  if (today) {
    today.textContent = new Date().toLocaleDateString("en-IN", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  // Ctrl + S adds the item (setupKeyPressHandler at the top of this file)
  ["adminQuantityInput", "adminDisInput"].forEach((id) => {
    document
      .getElementById(id)
      .addEventListener("input", updateSaleItemPreview);
  });

});

//#endregion

function submitOrder() {
  const customerSelect = document.getElementById("adminCustName");
  let customerName = customerSelect.value;
  if (selectedItems.length === 0) {
    SHOW_ERROR_POPUP("No items selected");
    return;
  }

  // debugger;
  const selectedPaymentStatus = getSelectedPaymentStatus();
  if (!selectedPaymentStatus) {
    SHOW_ERROR_POPUP("Payment status not selected");
    return;
  }

  const selectedGSTStatus = getSelectedGstStatus();
  if (!selectedGSTStatus) {
    SHOW_ERROR_POPUP("GST status not selected");
    return;
  }

  let orderSummary = `Customer: ${customerName}\nOrder Summary:\n`;
  let totalCost = 0;

  selectedItems.forEach((item) => {
    let itemTotal = item.price * item.quantity;
    totalCost += itemTotal;
    orderSummary += `Item: ${item.name}, Quantity: ${item.quantity}, Total: ₹${itemTotal}\n\n`;
  });

  const columnNames = [
    { displayName: "Item", actualName: "name" },
    { displayName: "Quantity", actualName: "quantity" },
    { displayName: "Price", actualName: "price" },
    { displayName: "Disc. %", actualName: "discount" },
    { displayName: "S Disc. %", actualName: "schemeDiscount" },
    { displayName: "Total", actualName: "total" },
  ];

  orderSummary += `\nTotal Cost: ₹${totalCost}`;
  let totalCostDisplay = document.getElementById("totalCost");
  const totalCostDisplayValue = totalCostDisplay.textContent;

  SHOW_CONFIRMATION_GRID_POPUP(
    selectedItems,
    columnNames,
    onSaleConfirmClick,
    "Proceed",
    "Back",
    `Summary - ${totalCostDisplayValue}`,
  );
}

function generateBillNumber(type = "Nature") {
  const now = new Date();

  // Format date (DDMMYY)
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yy = String(now.getFullYear()).slice(-2);

  // Format time (HHmm)
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");

  // Add random 3-digit number
  const random = Math.floor(100 + Math.random() * 900);

  if (type === "Nature") {
    return `Nature/${dd}${mm}${yy}${hh}${min}${random}`;
  } else {
    return `${dd}${mm}${yy}${hh}${min}${random}`;
  }
}

function prepareInputDataForSale() {
  const paymentStatus = getSelectedPaymentStatus();
  const saleType = getSelectedSaleType();
  const gstStatus = getSelectedGstStatus();
  const comment = document.getElementById("commentsSaleInput").value;
  let totalCostDisplay = document.getElementById("totalCost");
  const totalCostDisplayValue = totalCostDisplay.textContent;
  let totalCostNumValue = parseFloat(
    totalCostDisplayValue.replace(/[₹,]/g, ""),
  );
  const adminSkNameCtrl = document.getElementById("adminCustName");
  const customerName = adminSkNameCtrl?.value || "Unknown";

  const generatedBillNo = generateBillNumber();
  const inputData = selectedItems.map((item) => {
    const itemData = stockItemDataList.find(
      (data) => data.item.trim() === item.name.trim(),
    );
    const isWeight =
      item.type.toString().toLowerCase() === unitType.toString().toLowerCase();
    const baseQuantity = isWeight ? item.quantity / 1000 : item.quantity;
    const baseTotal = baseQuantity * item.price;
    return {
      ...item,
      productUnitType: item.type,
      discount: item.discount ?? 0,
      discountAmount: Number(item.discountAmount) || 0,
      schemeDiscount: item.schemeDiscount ?? 0,
      schemeDiscountAmount: Number(item.schemeDiscountAmount) || 0,
      paymentStatus: paymentStatus,
      saleType: saleType,
      comment: comment,
      customerName: customerName,
      location: "Natures",
      type: "Sale",
      baseTotal: Number(baseTotal.toFixed(2)),
      total: Number(Number(item.total).toFixed(2)),
      totalBillCost: totalCostNumValue,
      billNo: generatedBillNo,
      category: item.category,
      devType: selectedUserObj?.devType,
      batch: "",
      expiryDays: "",
      productType: "",
      stockDateTime: "",
      gstStatus: gstStatus,
      hsn: itemData?.hsnNo ?? "",
      gstPercent: itemData?.gstPercentage ?? 0,
    };
  });

  inputDataForSale = inputData; // assign to main inputDataForSale
  return inputData;
}

function resetBill() {
  resetSaleFields();
}

function combineItemsByNameForWhatsapp() {
  const grouped = {};
  inputDataForSale.forEach((item) => {
    const name = item.name;

    if (!grouped[name]) {
      // Shallow copy the object to avoid mutation
      grouped[name] = { ...item };
    } else {
      // Combine fields
      grouped[name].quantity += item.quantity;
      grouped[name].baseTotal += item.baseTotal;
      grouped[name].total += item.total;

      // Optionally: keep the latest stockDateTime
      const prevDate = new Date(grouped[name].stockDateTime);
      const currentDate = new Date(item.stockDateTime);
      if (currentDate > prevDate) {
        grouped[name].stockDateTime = item.stockDateTime;
      }
    }
  });

  // Convert grouped object back to array
  const updatedDataForSale = Object.values(grouped);
  return updatedDataForSale;
}

async function onSaleConfirmClick() {
  if (isSaleSaveInProgress) return;
  isSaleSaveInProgress = true;

  try {
    const dataForSale = prepareInputDataForSale();
    if (dataForSale.length === 0) {
      SHOW_ERROR_POPUP("Click the + button to add new data.");
      return;
    }

    const pendingSales = await DB_GET(
      OFFLINE_DATA_DB.pendingSalesKey,
      OFFLINE_DATA_DB.dbName,
      OFFLINE_DATA_DB.storeName,
      true,
    );
    if (pendingSales !== null && !Array.isArray(pendingSales)) {
      throw new Error("The local pending-sale queue is invalid.");
    }

    const billNo = dataForSale[0].billNo;
    const saleRecord = {
      id: `${billNo}-${Date.now()}`,
      billNo,
      createdAt: new Date().toISOString(),
      status: "pending_api_sync",
      data: dataForSale,
    };
    await DB_SET(
      OFFLINE_DATA_DB.pendingSalesKey,
      [...(pendingSales || []), saleRecord],
      OFFLINE_DATA_DB.dbName,
      OFFLINE_DATA_DB.storeName,
    );
    await updatePendingSalesSyncNotice();
    notifyPendingSalesChanged();

    SHOW_SPECIFIC_DIV("billContainer");
    const downloadButton = document.getElementById("downloadPdfButton");
    downloadButton.onclick = () => downloadBillAsPDF();
  } catch (error) {
    console.error("Failed to save the sale locally.", error);
    SHOW_ERROR_POPUP("Unable to save this sale locally. Please try again.");
  } finally {
    isSaleSaveInProgress = false;
  }
}

async function updatePendingSalesSyncNotice() {
  const notice = document.getElementById("pendingSalesSyncNotice");
  if (!notice) return;

  try {
    const pendingSales = await DB_GET(
      OFFLINE_DATA_DB.pendingSalesKey,
      OFFLINE_DATA_DB.dbName,
      OFFLINE_DATA_DB.storeName,
      true,
    );
    if (pendingSales !== null && !Array.isArray(pendingSales)) {
      throw new Error("The local pending-sale queue is invalid.");
    }

    const count = (pendingSales || []).length;
    notice.textContent = `${count} ${count === 1 ? "sale" : "sales"} sync pending`;
    notice.hidden = count === 0;
  } catch (error) {
    console.error("Failed to read the pending-sale count.", error);
    notice.textContent = "Pending count unavailable";
    notice.hidden = false;
  }
}

async function syncPendingSalesAndStock() {
  if (isSaleSyncInProgress) return;
  isSaleSyncInProgress = true;

  
  const syncButton = document.getElementById("syncPendingSalesBtn");
  if (syncButton) {
    syncButton.disabled = true;
    syncButton.setAttribute("aria-busy", "true");
    syncButton.classList.add("is-syncing");
  }

  let syncedSalesCount = 0;
  let failedSalesCount = 0;
  let pendingQueueReadFailed = false;

  try {
    let pendingSales = [];
    try {
      const storedSales = await DB_GET(
        OFFLINE_DATA_DB.pendingSalesKey,
        OFFLINE_DATA_DB.dbName,
        OFFLINE_DATA_DB.storeName,
        true,
      );
      if (storedSales !== null && !Array.isArray(storedSales)) {
        throw new Error("The local pending-sale queue is invalid.");
      }
      pendingSales = storedSales || [];
    } catch (error) {
      console.error("Failed to read the local pending-sale queue.", error);
      pendingQueueReadFailed = true;
    }

    for (const queuedSale of pendingSales) {
      if (
        !queuedSale ||
        typeof queuedSale.id !== "string" ||
        !Array.isArray(queuedSale.data) ||
        queuedSale.data.length === 0
      ) {
        console.error(
          "Invalid sale record in the local pending-sale queue.",
          queuedSale,
        );
        failedSalesCount++;
        continue;
      }

      try {
        const response = await CALL_API("CREATE_SALE",queuedSale.data);

        if (response?.status !== true) {
          console.warn("Sale remains in the local pending-sale queue.", {
            billNo: queuedSale.billNo,
            response,
          });
          failedSalesCount++;
          continue;
        }

        const latestPendingSales = await DB_GET(
          OFFLINE_DATA_DB.pendingSalesKey,
          OFFLINE_DATA_DB.dbName,
          OFFLINE_DATA_DB.storeName,
          true,
        );
        if (
          latestPendingSales !== null &&
          !Array.isArray(latestPendingSales)
        ) {
          throw new Error("The local pending-sale queue is invalid.");
        }

        await DB_SET(
          OFFLINE_DATA_DB.pendingSalesKey,
          (latestPendingSales || []).filter(
            (sale) => sale?.id !== queuedSale.id,
          ),
          OFFLINE_DATA_DB.dbName,
          OFFLINE_DATA_DB.storeName,
        );
        
        notifyPendingSalesChanged();
        syncedSalesCount++;
      } catch (error) {
        console.error(
          `Failed to sync pending sale ${queuedSale.billNo || queuedSale.id}.`,
          error,
        );
        failedSalesCount++;
      }
    }

    await updatePendingSalesSyncNotice();
    const stockResponse = await CALL_API("UPDATE_STOCK", {});
    if (stockResponse?.status !== true) {
      console.error("Stock update failed.", stockResponse);
      SHOW_ERROR_POPUP(
        "Stock update failed. Retry sync to update stock; unsaved sales remain in the local pending queue.",
      );
      return;
    }

    if (failedSalesCount > 0) {
      SHOW_ERROR_POPUP(
        `Stock updated, but ${failedSalesCount} pending sale(s) could not be synced and remain queued.`,
      );
      return;
    }

    if (pendingQueueReadFailed) {
      SHOW_ERROR_POPUP(
        "Stock updated, but the local pending-sale queue could not be read. Please retry the sync.",
      );
      return;
    }

    SHOW_SUCCESS_POPUP(
      syncedSalesCount > 0
        ? `Stock updated successfully. ${syncedSalesCount} pending sale(s) synced.`
        : "Stock update completed. No pending sales were waiting to sync.",
    );
  } catch (error) {
    console.error("Failed to sync pending sales and stock.", error);
    SHOW_ERROR_POPUP(
      "Unable to complete stock sync. Unsent sales remain in the local pending queue.",
    );
  } finally {
    if (syncButton) {
      syncButton.disabled = false;
      syncButton.removeAttribute("aria-busy");
      syncButton.classList.remove("is-syncing");
    }
    isSaleSyncInProgress = false;
  }
}

function getSelectedPaymentStatus() {
  const paidRadio = document.getElementById("paidStatus");
  const pendingRadio = document.getElementById("pendingStatus");

  if (paidRadio.checked) {
    return "paid";
  } else if (pendingRadio.checked) {
    return "pending";
  }
  return null;
}

function resetSaleFields() {
  const tableBody = document.getElementById("adSaleTableTBody");
  const adminSkNameCtrl = document.getElementById("adminCustName");
  document.getElementById("adminCustNameClrBtn").style.display = "none";
  let totalCostDisplay = document.getElementById("totalCost");
  adminSkNameCtrl.value = "";
  selectedCustomerName = "";
  selectedItem = "";
  selectedItems = [];
  isCustomerManuallyAdded = false;

  tableBody.innerHTML = "";
  totalCostDisplay.textContent = `₹0.00`;
  updateSaleCartMeta();
  document.querySelectorAll('input[name="paymentStatus"]').forEach((radio) => {
    radio.checked = false;
  });

  SHOW_SPECIFIC_DIV("adminHomeContainer");
}

function downloadBillAsPDF() {
  // Generate a custom timestamp
  const now = new Date();
  const day = now.getDate().toString().padStart(2, "0");
  const month = now.toLocaleString("en-US", { month: "short" }); // Jan, Feb, etc.
  const year = now.getFullYear().toString().slice(2); // Last two digits of the year
  const hours = now.getHours().toString().padStart(2, "0");
  const minutes = now.getMinutes().toString().padStart(2, "0");
  const seconds = now.getSeconds().toString().padStart(2, "0");

  const adminSkNameCtrl = document.getElementById("adminCustName");
  let totalCostDisplay = document.getElementById("totalCost");

  const { jsPDF } = window.jspdf; // Access jsPDF from the library
  const pdf = new jsPDF();

  // Access the dynamically created grid table
  const gridContainer = document.getElementById("confirmationGridContainer");
  const table = gridContainer.querySelector("table"); // Fetch the table inside the container

  if (!table) {
    console.error("No table found inside the confirmation grid container.");
    return;
  }

  // Extract headers and rows from the table
  const headers = [...table.querySelectorAll("thead th")].map(
    (th) => th.innerText.trim(), // Ensure no extra spaces
  );
  const rows = [...table.querySelectorAll("tbody tr")].map((tr) =>
    [...tr.querySelectorAll("td")].map((td) => td.innerText.trim()),
  );

  // Add heading and details to the PDF
  pdf.setFont("helvetica", "normal"); // Use a consistent font
  pdf.setFontSize(14);

  const customerName = adminSkNameCtrl?.value || "Unknown";
  const totalAmount = totalCostDisplay?.textContent.trim() || "0.00";

  // Write details on the PDF
  pdf.text(`Date: ${day}-${month}-${year}`, 14, 15);
  pdf.text(`Name: ${customerName}`, 14, 25); // Customer name at x=14, y=15
  pdf.text(`Total: ${totalAmount}`, 14, 35, {
    charSpace: 0.2, // Adjust character spacing to avoid extra space issues
  });

  // Add a logo to the right side
  const logo = logo64Url;
  const logoWidth = 40; // Adjust the width of the logo
  const logoHeight = 20; // Adjust the height of the logo
  const pageWidth = pdf.internal.pageSize.width;
  pdf.addImage(
    logo,
    "PNG",
    pageWidth - logoWidth - 10,
    10,
    logoWidth,
    logoHeight,
  );

  // Add the table to the PDF
  pdf.autoTable({
    startY: 45, // Start the table below the text
    head: [headers],
    body: rows,
    theme: "grid",
    styles: {
      fontSize: 10, // Adjust font size for better readability
      cellPadding: 4, // Add padding for a cleaner layout
    },
    headStyles: {
      fillColor: [0, 153, 153], // Header background color
      textColor: [255, 255, 255], // Header text color
      fontStyle: "bold",
    },
    margin: { left: 10, right: 10 }, // Add left and right margins
  });

  const timestamp = `${day}${month}${year}${hours}${minutes}${seconds}`;

  // Download the PDF
  pdf.save(`Sale_${timestamp}.pdf`);

  resetBill();
}

function getSelectedSaleType() {
  const cashSaleRdo = document.getElementById("cashSale");
  const bankSaleRdo = document.getElementById("bankSale");

  if (cashSaleRdo.checked) {
    return "Cash";
  } else if (bankSaleRdo.checked) {
    return "Bank";
  }
  return null;
}

function getSelectedGstStatus() {
  const gstYesStatus = document.getElementById("gstYesStatus");
  const gstNoStatus = document.getElementById("gstNoStatus");

  if (gstYesStatus.checked) {
    return "Yes";
  } else if (gstNoStatus.checked) {
    return "No";
  }
  return null;
}

async function newUserInsert() {
  const newUserTxtBoxCtrl = document.getElementById("newUserTxtBox");
  const adminCustNameCtrl = document.getElementById("adminCustName");
  let mobileNumber = document.getElementById("mobileNumberTxtBox").value.trim();
  let email = document.getElementById("emailTxtBox").value.trim();

  if (newUserTxtBoxCtrl.value.trim() === "") {
    SHOW_ERROR_POPUP("Please enter User Name");
    return;
  }

  if (mobileNumber === "") {
    SHOW_ERROR_POPUP("Please enter Mobile Number.");
    return;
  }

  // Validate mobile number (10 digits)
  if (!/^\d{10}$/.test(mobileNumber)) {
    SHOW_ERROR_POPUP("Please enter a valid 10-digit Mobile Number.");
    return;
  }

  selectedCustomerName = newUserTxtBoxCtrl.value.trim();
  selectedCustomerName = selectedCustomerName.replace(/\b\w/g, (char) =>
    char.toUpperCase(),
  );

  isCustomerManuallyAdded = true;

  const request = {
    name: selectedCustomerName,
    mobileNumber: mobileNumber,
    email: email,
  };
  const onlineRes = await IS_ONLINE();
  if (onlineRes) {
    await CALL_API("ADD_NEW_USER", request);
    await reInitializedUserList(true);
    adminCustNameCtrl.value = newUserTxtBoxCtrl?.value;
    SHOW_SUCCESS_POPUP("User Inserted Successfully!");
    SHOW_SPECIFIC_DIV("adminHomeContainer");
    document.getElementById("mobileNumberTxtBox").value = "";
    document.getElementById("emailTxtBox").value = "";
  }
}

function shareWhatsappBtnClick() {
  const dataForWhatsapp = combineItemsByNameForWhatsapp();
  renderWhatsappMessage(selectedUserObj?.mobile, dataForWhatsapp);
}

function backToSaleContainer() {
  const adminCustNameCtrl = document.getElementById("adminCustName");
  const newUserTxtBoxCtrl = document.getElementById("newUserTxtBox");
  adminCustNameCtrl.value = newUserTxtBoxCtrl?.value;
  SHOW_SPECIFIC_DIV("adminHomeContainer");
}

function populateSaleFromUserOrder() {
  const adminSkNameCtrl = document.getElementById("adminCustName");
  adminSkNameCtrl.value = userOrderInfo[0]?.customerName;
  document.getElementById("adminItemInputClrBtn").style.display = "flex";
  document.getElementById("pendingStatus").checked = true;

  const tableBody = document.getElementById("adSaleTableTBody");
  tableBody.innerHTML = ""; // Clear old table data

  selectedItems = [];

  userOrderInfo.forEach((item) => {
    selectedItems.push(item);

    const row = document.createElement("tr");
    row.id = `row-${item.key}`; // Use the key as the unique row id
    row.innerHTML = `
      <td>
        <img src="https://i.postimg.cc/cJZRzYzT/delete-Icon.png" alt="Delete" 
        onclick="deleteSaleRow('${item.key}')" 
        style="cursor: pointer; width: 20px; height: 20px;">
      </td>
      <td>${item.name}</td>
      <td>${item.quantity}</td>
      <td>₹${Number(item.price).toFixed(2)}</td>
      <td>${item.discount || 0}%</td>
       <td>${item?.schemeDiscount || 0}%</td>
      <td>₹${Number(item.total).toFixed(2)}</td>
    `;
    tableBody.appendChild(row);
  });

  updateFinalTotal();
}
