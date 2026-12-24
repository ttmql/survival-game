/* Inventory, equipment/accessory UI, workbench, storage, furnace, stele and item details. */
(function () {
  "use strict";

  const { CONFIG } = Wilds;
  const { ITEM_DETAIL_TIMEOUT_MS, CREATIVE_ITEM_GROUPS, creativeCategoryFor, skillKeyLabel } = Wilds._game;

  Object.assign(Wilds.Game.prototype, {
    creativeItemCategory(item) {
      return creativeCategoryFor(item);
    },

    searchCreativeItems(query = "") {
      const catLabels = { tools: "工具", equipment: "装备", materials: "耗材", fixtures: "杂物" };
      const ordered = [];
      for (const cat of ["tools", "equipment", "materials", "fixtures"]) {
        for (const item of CREATIVE_ITEM_GROUPS[cat] || []) {
          ordered.push({ item, catLabel: catLabels[cat] });
        }
      }
      const trimmed = String(query || "").trim().toLowerCase();
      if (!trimmed) return ordered.map((entry) => entry.item);
      const tokens = trimmed.split(/\s+/).filter(Boolean);
      const matches = [];
      for (let i = 0; i < ordered.length; i += 1) {
        const { item, catLabel } = ordered[i];
        const nameLower = String(item.name || "").toLowerCase();
        const idLower = String(item.id || "").toLowerCase();
        const descLower = String(item.description || "").toLowerCase();
        const haystack = `${nameLower} ${idLower} ${descLower} ${catLabel}`;
        if (!tokens.every((t) => haystack.includes(t))) continue;
        let rank = 4;
        if (nameLower === trimmed) rank = 0;
        else if (nameLower.startsWith(trimmed)) rank = 1;
        else if (nameLower.includes(trimmed)) rank = 2;
        else if (idLower.includes(trimmed)) rank = 3;
        matches.push({ item, rank, index: i });
      }
      matches.sort((a, b) => (a.rank - b.rank) || (a.index - b.index));
      return matches.map((entry) => entry.item);
    },

    renderCreativeCatalogue() {
      if (!this.creativeItemGrid || !this.creativeCategories) return;
      const picked = this.inventory.itemDefinition(this.creativePick);
      const isSearch = this.creativeCategory === "search";
      const query = String(this.creativeSearchQuery || "");
      const hasQuery = Boolean(query.trim());
      const items = isSearch
        ? this.searchCreativeItems(query)
        : (CREATIVE_ITEM_GROUPS[this.creativeCategory] || []);

      const hint = document.getElementById("creativeSelectionHint");
      if (hint) {
        if (picked) hint.textContent = "已选择「" + picked.name + "」，点击装备栏放入。";
        else if (isSearch) hint.textContent = hasQuery ? "搜索结果共 " + items.length + " 件，点击选择后再点击装备栏放入。" : "输入关键字即可跨分类检索全部 " + items.length + " 件物品。";
        else hint.textContent = "选择物品，再点击下方装备栏放入。";
      }

      if (this.creativeSearchBar) this.creativeSearchBar.classList.toggle("is-active", isSearch);
      if (this.creativeSearchInput && this.creativeSearchInput.value !== query) {
        this.creativeSearchInput.value = query;
      }
      if (this.creativeSearchClear) this.creativeSearchClear.hidden = !query.length;
      if (this.creativeSearchCount) {
        this.creativeSearchCount.hidden = !isSearch;
        this.creativeSearchCount.textContent = hasQuery ? ("找到 " + items.length + " 件") : ("共 " + items.length + " 件");
      }

      this.creativeCategories.replaceChildren();
      for (const [id, name] of [["tools", "工具"], ["equipment", "装备"], ["materials", "耗材"], ["fixtures", "杂物"], ["search", "搜索"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "exit-button";
        button.textContent = name;
        button.dataset.category = id;
        button.setAttribute("aria-pressed", String(this.creativeCategory === id));
        button.addEventListener("click", () => {
          this.creativeCategory = id;
          if (id !== "search") {
            this.creativeSearchQuery = "";
            if (this.creativeSearchInput) this.creativeSearchInput.value = "";
          }
          this.renderCreativeCatalogue();
          if (id === "search") this.creativeSearchInput?.focus?.();
        });
        this.creativeCategories.appendChild(button);
      }

      this.creativeItemGrid.replaceChildren();
      if (isSearch && items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "creative-empty-state";
        empty.textContent = "未找到匹配「" + query.trim() + "」的物品，请尝试更换关键字或点击 × 清空。";
        this.creativeItemGrid.appendChild(empty);
        return;
      }
      for (const item of items) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "inv-slot creative-item";
        button.classList.toggle("is-selected", this.creativePick === item.id);
        button.dataset.item = item.id;
        button.setAttribute("aria-label", item.name);
        button.setAttribute("aria-pressed", String(this.creativePick === item.id));
        button.innerHTML = Wilds.itemIcon(item);
        const name = document.createElement("span");
        name.className = "creative-item-name";
        name.textContent = item.name;
        button.appendChild(name);
        const stack = { itemId: item.id, count: this.inventory.maxStackFor(item.id), durability: item.maxDurability };
        button.addEventListener("pointerenter", () => this.showItemDetails(stack, true));
        button.addEventListener("pointerleave", () => this.hideItemDetails());
        button.addEventListener("click", () => {
          this.creativePick = item.id;
          this.renderCreativeCatalogue();
        });
        this.creativeItemGrid.appendChild(button);
      }
    },

    buildInventory() {
      for (let i = 0; i < Wilds.INVENTORY_LAYOUT.equipment; i += 1) {
        const button = this.createInventorySlot("equipment", i);
        this.inventoryButtons.equipment.push(button);
        this.hotbar.appendChild(button);
      }
      for (let i = 0; i < Wilds.INVENTORY_LAYOUT.accessories; i++) {
        const button = this.createInventorySlot("accessories", i);
        this.inventoryButtons.accessories.push(button);
        this.accessoryGrid.appendChild(button);
      }
      for (let i = 0; i < Wilds.INVENTORY_LAYOUT.backpack; i += 1) {
        const button = this.createInventorySlot("backpack", i);
        this.inventoryButtons.backpack.push(button);
        this.backpackGrid.appendChild(button);
      }

      this.renderInventory();
    },

    createInventorySlot(area, index) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "inv-slot is-empty";
      button.dataset.area = area;
      button.dataset.index = String(index);
      button.addEventListener("pointerenter", () => {
        this.showItemDetails(this.inventory.getSlot(area, index), true, { area, index });
        window.clearTimeout(this.itemDetailTimer);
        this.itemDetailTimer = 0;
      });
      button.addEventListener("pointerleave", () => this.hideItemDetails());
      button.setAttribute("aria-label", "空槽位");
      return button;
    },

    bindInventoryEvents() {
      const handleClick = (event) => {
        if (performance.now() < this.suppressSlotClickUntil) return;
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        this.handleSlotClick(button.dataset.area, Number(button.dataset.index));
      };

      const handleDoubleClick = (event) => {
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        event.preventDefault();
        this.handleSlotDoubleClick(button.dataset.area, Number(button.dataset.index));
      };

      this.hotbar.addEventListener("click", handleClick);
      this.backpackGrid.addEventListener("click", handleClick);
      this.accessoryGrid.addEventListener("click", handleClick);
      this.hotbar.addEventListener("dblclick", handleDoubleClick);
      this.backpackGrid.addEventListener("dblclick", handleDoubleClick);

      const handleContextMenu = (event) => {
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        event.preventDefault();
        const area = button.dataset.area;
        const index = Number(button.dataset.index);
        const stack = this.inventory.getSlot(area, index);
        if (
          this.inventory.itemDefinition(stack?.itemId)?.worldUse === "creationScroll" &&
          this.selectedSlot &&
          this.selectedSlot.area === area &&
          this.selectedSlot.index === index
        ) {
          this.useCreationScroll();
          return;
        }
        this.dropInventoryStack(area, index);
      };

      this.hotbar.addEventListener("contextmenu", handleContextMenu);
      this.backpackGrid.addEventListener("contextmenu", handleContextMenu);

      const startFoodPress = (event) => {
        if (event.button !== 0) return;
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        const area = button.dataset.area;
        const index = Number(button.dataset.index);
        const stack = this.inventory.getSlot(area, index);
        if (!stack) return;
        const item = this.inventory.itemDefinition(stack.itemId);
        if (!item || !item.edible) return;

        this.clearFoodPress();
        this.foodPress = {
          area,
          index,
          pointerId: event.pointerId,
          timer: window.setTimeout(() => {
            this.foodPress = null;
            this.eatFood(area, index);
          }, 620),
        };
      };

      const endFoodPress = () => {
        this.clearFoodPress();
      };

      for (const grid of [this.hotbar, this.backpackGrid]) {
        grid.addEventListener("pointerdown", startFoodPress);
        grid.addEventListener("pointerup", endFoodPress);
        grid.addEventListener("pointercancel", endFoodPress);
        grid.addEventListener("pointerleave", endFoodPress);
      }

      this.bagButton.addEventListener("click", () => {
        this.openBackpack();
      });

      this.sortBackpackButton.addEventListener("click", () => this.sortBackpack());
      this.closeBackpackButton.addEventListener("click", () => {
        this.closeBackpack();
      });

      this.closeWorkbenchButton.addEventListener("click", () => {
        this.closeWorkbench();
      });

      this.closeSteleButton.addEventListener("click", () => {
        this.closeStele();
      });

      this.closeStorageButton.addEventListener("click", () => {
        this.closeStorage();
      });

      this.closeFurnaceButton.addEventListener("click", () => {
        this.closeFurnace();
      });

      this.recipeDetail.addEventListener("click", (event) => {
        const button = event.target.closest(".craft-button");
        if (button) {
          if (button.disabled) return;
          this.craftRecipe(button.dataset.recipe);
        }
      });
      this.recipeList.addEventListener("click", event => {
        const card = event.target.closest(".recipe-card");
        if (card) {
          this.showRecipeDetails(card.dataset.recipe);
        }
      });
    },

    renderInventory() {
      this.syncAccessories();
      this.updateSkillBindings();
      for (const area of ["equipment", "backpack", "accessories"]) {
        const buttons = this.inventoryButtons[area] || [];
        for (let i = 0; i < buttons.length; i += 1) {
          this.renderInventorySlot(buttons[i], area, i);
        }
      }

      if (this.workbenchOpen) {
        this.renderRecipes();
      }
      if (this.summonerOpen) this.renderSummonerPanel();
    },

    renderSelection() {
      for (const area of ["equipment", "backpack", "accessories"]) {
        const buttons = this.inventoryButtons[area] || [];
        for (let i = 0; i < buttons.length; i += 1) {
          const selected = Boolean(
            this.selectedSlot &&
            this.selectedSlot.area === area &&
            this.selectedSlot.index === i
          );
          buttons[i].classList.toggle("is-selected", selected || (this.swapSelection?.area === area && this.swapSelection.index === i));
        }
      }
    },

    renderInventorySlot(button, area, index) {
      const stack = this.inventory.getSlot(area, index);
      const selected = Boolean(
        this.selectedSlot &&
        this.selectedSlot.area === area &&
        this.selectedSlot.index === index
      );
      const areaLabel = area === "equipment" ? "装备栏" : area === "accessories" ? "首饰栏" : "背包";

      button.classList.toggle("is-selected", selected || (this.swapSelection?.area === area && this.swapSelection.index === index));

      if (!stack) {
        const emptyKey = `empty:${area}:${index}`;
        if (button._renderKey === emptyKey) return;
        button._renderKey = emptyKey;
        button.classList.add("is-empty");
        button.dataset.item = "";
        button.innerHTML = "";
        button.setAttribute("aria-label", areaLabel + "第 " + (index + 1) + " 格，空");
        return;
      }

      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item) {
        const unknownKey = `unknown:${area}:${index}:${stack.itemId}`;
        if (button._renderKey === unknownKey) return;
        button._renderKey = unknownKey;
        button.classList.add("is-empty");
        button.dataset.item = "";
        button.innerHTML = "";
        button.setAttribute("aria-label", areaLabel + "第 " + (index + 1) + " 格，未知物品");
        return;
      }

      const creative = this.isCreative();
      const skillKey = area === "equipment" && item.skill ? this.skillBindingLabel(item.id) : null;
      const remaining = skillKey ? Math.ceil(this.skillCooldownRemaining(stack)) : 0;
      const spellId = skillKey && item.skill === "summoner" ? this.summoner.selection : "";
      const channeling = skillKey && item.skill === "summoner" ? Number(Boolean(this.summoner.channel)) : 0;
      const maximum = item.maxDurability || 1;
      const current = Number.isFinite(stack.durability) ? stack.durability : maximum;
      const durabilitySig = item.kind === "equipment"
        ? (creative ? "inf" : `${stack.durability ?? item.maxDurability}:${Math.round(current)}:${((Math.max(0, Math.min(maximum, current)) / maximum) * 100).toFixed(1)}`)
        : "none";
      const renderKey = `${stack.itemId}:${stack.count}:${creative ? 1 : 0}:${durabilitySig}:${skillKey || ""}:${remaining}:${spellId}:${channeling}`;
      if (button._renderKey === renderKey) return;
      button._renderKey = renderKey;

      button.classList.remove("is-empty");
      button.dataset.item = stack.itemId;

      let html = Wilds.itemIcon(item);
      if (skillKey) {
        if (item.skill === "summoner") {
          html += `<span class="skill-name">${this.summoner.spell.name}</span>`;
          const state = channeling ? "引导" : remaining ? `${remaining}s` : "就绪";
          html += `<span class="skill-cooldown">${state}</span>`;
        } else if (remaining) html += `<span class="skill-cooldown">${remaining}s</span>`;
        html += `<span class="skill-durability">${creative ? "∞" : (stack.durability ?? item.maxDurability) + "/" + item.maxDurability}</span>`;
        html += `<span class="skill-binding">${skillKey}</span>`;
      }
      if (creative && item.maxDurability > 0) {
        if (!skillKey) html += '<span class="item-count">∞</span>';
      } else if (item.kind === "equipment" && item.maxDurability > 0) {
        const clamped = Math.max(0, Math.min(maximum, current));
        const percent = maximum > 0 ? (clamped / maximum) * 100 : 0;
        const colorClass = percent > 70 ? "is-good" : percent >= 30 ? "is-warn" : "is-bad";

        html +=
          '<span class="durability-bar" aria-hidden="true">' +
          '<i class="durability-fill ' + colorClass + '" style="width:' + percent.toFixed(1) + '%"></i>' +
          "</span>";
      } else if (stack.count > 1) {
        html += '<span class="item-count">' + stack.count + "</span>";
      }

      button.innerHTML = html;

      let aria = areaLabel + "第 " + (index + 1) + " 格，" + item.name;
      if (item.kind === "equipment") {
        aria += creative ? "，无限耐久" : "，耐久 " + Math.round(current) + " / " + maximum;
      } else {
        aria += "，数量 " + stack.count;
      }
      if (skillKey) aria += "，技能键 " + skillKey;
      if (skillKey && item.skill === "summoner") aria += "，当前技能 " + this.summoner.spell.name + "，点击选择技能";
      aria += "，双击查看说明";
      button.setAttribute("aria-label", aria);
    },

    getHeldEquipment() {
      if (!this.selectedSlot || this.selectedSlot.area !== "equipment") return null;
      const stack = this.inventory.getSlot("equipment", this.selectedSlot.index);
      if (!stack) return null;
      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item || item.kind !== "equipment") return null;
      return { ...this.selectedSlot, stack, item };
    },

    skillBindingLabel(itemId) {
      for (const [code, skill] of this.skillBindings || []) {
        if (skill.item.id === itemId) return skillKeyLabel(code);
      }
      return null;
    },

    syncHeldStats() {
      if (!this.player) return;
      const held = this.getHeldEquipment();
      const bonus = held && Number.isFinite(held.item.attackBonus) ? held.item.attackBonus : 0;
      this.player.attackDamage = this.player.baseAttackDamage + bonus;
    },

    handleSlotClick(area, index) {
      if (this.paused || this.isDead) return;
      if (area === "equipment" && this.selectedSlot?.index !== index) this.audio?.cue?.("switchSlot");
      if (area === "equipment" && this.canUseWorldInput() &&
          this.inventory.getSlot(area, index)?.itemId === "summoner_bracelet") {
        this.selectedSlot = { area, index };
        this.openGamePanel("summoner");
        this.renderInventory();
        this.syncHeldStats();
        return;
      }
      if (this.isCreative()) {
        if (area === "accessories") {
          const picked = this.creativePick ? this.inventory.itemDefinition(this.creativePick) : null;
          if (picked?.passive) {
            if (!this.inventory.accessories.some((s, idx) => idx !== index && s?.itemId === picked.id)) {
              this.inventory.setSlot(area, index, {
                itemId: picked.id,
                count: 1,
                ...(picked.maxDurability > 0 ? { durability: picked.maxDurability } : {}),
              });
              this.renderInventory();
              this.syncHeldStats();
              return;
            }
          }
          if (this.inventory.getSlot(area, index)?.itemId === "illusion_necklace") {
            this.openIllusionPanel();
          }
          return;
        }
        if (area !== "equipment") return;
        if (this.creativePick) {
          const item = this.inventory.itemDefinition(this.creativePick);
          if (item) {
            this.inventory.setSlot(area, index, {
              itemId: item.id,
              count: this.inventory.maxStackFor(item.id),
              ...(item.maxDurability > 0 ? { durability: item.maxDurability } : {}),
            });
          }
        }
        this.selectedSlot = { area, index };
        this.swapSelection = null;
        this.renderInventory();
        this.syncHeldStats();
        this.hideItemDetails();
        return;
      }
      const slots = this.inventory.getSlots(area);
      if (!slots || index < 0 || index >= slots.length) return;
      this.cancelMining();
      this.hideItemDetails();
      this.lastSlotClick = null;
      const to = { area, index }, from = this.swapSelection;
      if (area === "accessories" && !from && this.inventory.getSlot(area, index)?.itemId === "illusion_necklace") {
        this.openIllusionPanel();
        return;
      }
      if (from && (from.area === "accessories" || area === "accessories")) {
        if ((from.area !== area || from.index !== index) && !this.inventory.swap(from, to)) {
          this.showToast("首饰栏仅接受被动装备，同款限一件");
        }
        this.swapSelection = null;
      } else if (area === "equipment") {
        if (from?.area === "backpack") {
          this.inventory.swap(from, to);
          this.swapSelection = null;
        } else {
          this.swapSelection = this.backpackOpen ? to : null;
        }
        this.selectedSlot = to;
      } else {
        if (from && (from.area !== area || from.index !== index)) {
          this.inventory.swap(from, to);
          this.swapSelection = null;
        } else {
          this.swapSelection = from ? null : to;
        }
      }
      this.renderInventory();
      this.syncHeldStats();
      const stack = this.inventory.getSlot(area, index);
      if (stack) this.showItemDetails(stack, true, to);
    },

    renderSummonerPanel() {
      const bracelet = this.summoner.equipped();
      const cooldown = Math.ceil(this.summoner.remaining(bracelet));
      const locked = !bracelet || cooldown > 0 || Boolean(this.summoner.channel);
      const key = bracelet && this.skillBindingLabel(bracelet.item.id);
      this.summonerStatus.textContent = this.summoner.channel ? "引导中，结束后可更改技能"
        : cooldown ? `冷却剩余 ${cooldown} 秒 · 技能选择已锁定`
        : key ? `按 ${key} 施放 · 按 Tab 更改键位` : "将手环放入装备栏即可使用";
      if (!this.summonerSpells.childElementCount) {
        for (const [id, spell] of Object.entries(Wilds.SUMMONER_SPELLS)) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "summoner-spell";
          button.dataset.spell = id;
          button.style.setProperty("--spell-color", spell.color);
          const title = document.createElement("strong");
          title.textContent = spell.name;
          const description = document.createElement("span");
          description.textContent = spell.description;
          button.append(title, description);
          this.summonerSpells.appendChild(button);
        }
      }
      for (const button of this.summonerSpells.children) {
        button.setAttribute("aria-pressed", String(button.dataset.spell === this.summoner.selection));
        button.disabled = locked;
      }
    },

    openIllusionPanel() {
      if (this.paused || this.isDead || !this.passiveSlot("illusion")) return false;
      const opened = this.openGamePanel("illusion") || this.illusionOpen;
      if (opened) this.renderIllusionPanel();
      return Boolean(opened);
    },

    renderIllusionPanel() {
      if (!this.illusionChoices) return;
      const necklace = this.passiveSlot("illusion");
      const current = this.playerDisguise && Wilds._game?.MOB_TYPES?.[this.playerDisguise] ? this.playerDisguise : "player";
      const currentName = current === "player" ? "玩家本尊" : Wilds._game.MOB_TYPES[current].name;
      const lifeText = !necklace ? "未佩戴"
        : this.isCreative() ? "∞"
        : `${Math.ceil(necklace.durability ?? Wilds.ITEMS[necklace.itemId].maxDurability)}/${Wilds.ITEMS[necklace.itemId].maxDurability}秒`;
      if (this.illusionStatus) {
        this.illusionStatus.textContent = `当前外形：${currentName} · 耐久 ${lifeText} · 仅继承外观建模，不继承属性与攻击方式`;
      }
      const unequipBtn = document.getElementById("unequipIllusion");
      if (unequipBtn) unequipBtn.hidden = this.isCreative();

      const choices = [{ id: "player", name: "玩家本尊", kind: "本尊" }];
      for (const [id, def] of Object.entries(Wilds._game?.MOB_TYPES || {})) {
        choices.push({ id, name: def.name, kind: def.monster ? "怪物" : "动物" });
      }
      this.illusionChoices.replaceChildren();
      for (const entry of choices) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "illusion-choice" + (entry.id === current ? " is-active" : "");
        button.dataset.disguise = entry.id;
        button.setAttribute("aria-pressed", String(entry.id === current));
        const label = document.createElement("strong");
        label.textContent = entry.name;
        const kind = document.createElement("span");
        kind.className = "illusion-choice-kind";
        kind.textContent = entry.kind;
        button.append(label, kind);
        this.illusionChoices.appendChild(button);
      }
    },

    selectDisguise(type) {
      if (!this.passiveSlot("illusion")) {
        this.showToast("请先将【幻觉项链】佩戴到首饰栏");
        return false;
      }
      if (type === "player") {
        this.playerDisguise = null;
        this.audio?.cue?.("confirm");
        this.showToast("已恢复玩家本尊外形", 1400);
        this.renderIllusionPanel();
        return true;
      }
      const def = Wilds._game?.MOB_TYPES?.[type];
      if (!def) return false;
      this.playerDisguise = type;
      this.audio?.cue?.("confirm");
      this.showToast(`已幻化为【${def.name}】外形（仅继承外观建模）`, 1600);
      this.renderIllusionPanel();
      return true;
    },

    unequipIllusionNecklace() {
      const accessories = this.inventory?.accessories;
      if (!accessories) return false;
      const accIndex = accessories.findIndex(s => s?.itemId === "illusion_necklace");
      if (accIndex < 0) return false;
      const backpack = this.inventory.backpack;
      const emptyIndex = backpack.findIndex(s => !s);
      if (emptyIndex < 0) {
        this.showToast("背包已满，无法卸下");
        return false;
      }
      backpack[emptyIndex] = accessories[accIndex];
      accessories[accIndex] = null;
      this.playerDisguise = null;
      this.closeGamePanel("illusion");
      this.syncAccessories();
      this.renderInventory();
      this.syncHeldStats();
      this.showToast("已卸下【幻觉项链】并恢复本尊外形", 1400);
      return true;
    },

    sortBackpack() {
      this.audio?.cue?.("sort");
      this.inventory.sortBackpack();
      this.swapSelection = null;
      this.hideItemDetails();
      this.renderInventory();
      this.syncHeldStats();
    },

    handleSlotDoubleClick(area, index) {
      this.lastSlotClick = null;
      this.showItemDetails(this.inventory.getSlot(area, index), false, { area, index });
    },

    positionItemDetail(anchor) {
      if (!anchor || !this.itemDetail) return;
      const viewport = this.viewport.getBoundingClientRect();
      const target = anchor.area === "equipment"
        ? this.hotbar.getBoundingClientRect()
        : document.querySelector(".backpack-panel")?.getBoundingClientRect();
      if (!target || target.width === 0) return;

      const center = target.left + target.width / 2 - viewport.left;
      const halfWidth = Math.min(150, (viewport.width - 28) / 2);
      const left = Math.max(halfWidth + 14, Math.min(viewport.width - halfWidth - 14, center));
      const bottom = Math.max(8, viewport.bottom - target.top + 8);
      this.itemDetail.style.left = left + "px";
      this.itemDetail.style.transform = "translateX(-50%)";
      this.itemDetail.style.bottom = bottom + "px";
      this.itemDetail.style.top = "auto";

      // If the inventory panel is too tall or starts too near the top,
      // keep the description visible instead of pushing it off-screen.
      if (viewport.height - bottom - this.itemDetail.offsetHeight < 6) {
        this.itemDetail.style.bottom = "auto";
        this.itemDetail.style.top = "8px";
      }
    },

    resetItemDetailPosition() {
      if (!this.itemDetail) return;
      this.itemDetail.style.left = "";
      this.itemDetail.style.transform = "";
      this.itemDetail.style.bottom = "";
      this.itemDetail.style.top = "";
    },

    showItemDetails(stack, preserveSelection = false, anchor = null) {
      if (!stack) {
        this.hideItemDetails();
        return;
      }

      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item) return;

      this.itemDetailName.textContent = item.name;
      this.itemDetailType.textContent = Wilds.itemTypeLabel(item);
      this.itemDetailDescription.textContent = item.description;
      this.itemDetailCount.textContent = String(stack.count);
      this.itemDetailMax.textContent = String(this.inventory.maxStackFor(stack.itemId));

      if (item.kind === "equipment" && (item.unbreakable || this.isCreative())) {
        this.itemDetailDurability.textContent = "∞";
        this.itemDetailDurabilityMax.textContent = "∞";
        this.itemDetailDurabilityRow.hidden = false;
      } else if (item.kind === "equipment") {
        const maximum = item.maxDurability || 1;
        const current = Math.round(Number.isFinite(stack.durability) ? stack.durability : maximum);
        this.itemDetailDurability.textContent = String(current);
        this.itemDetailDurabilityMax.textContent = String(maximum);
        this.itemDetailDurabilityRow.hidden = false;
      } else {
        this.itemDetailDurabilityRow.hidden = true;
      }

      this.itemDetail.hidden = false;
      if (anchor) {
        this.positionItemDetail(anchor);
      } else {
        this.resetItemDetailPosition();
      }

      if (!preserveSelection) {
        // Inspecting an item from the workbench is not the start of a swap.
        this.selectedSlot = null;
        this.renderInventory();
        this.syncHeldStats();
      }

      if (this.itemDetailTimer) {
        window.clearTimeout(this.itemDetailTimer);
      }
      this.itemDetailTimer = window.setTimeout(() => {
        this.itemDetail.hidden = true;
        this.itemDetailTimer = 0;
      }, ITEM_DETAIL_TIMEOUT_MS);
    },

    clearFoodPress() {
      if (!this.foodPress) return;
      window.clearTimeout(this.foodPress.timer);
      this.foodPress = null;
    },

    eatFood(area, index) {
      if (this.isCreative()) return;
      const stack = this.inventory.getSlot(area, index);
      if (!stack) return;
      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item || !item.edible) return;

      if (this.player.manureDietHours > 0 && item.id !== "animal_manure" && !item.edible.clearNegative) {
        this.showToast("异食状态：现在只能食用动物粪便");
        return;
      }
      if (item.id === "cactus_juice") {
        this.audio?.cue?.("drinkPotion");
        this.spawnDesertVfx?.("cactus_drink", this.player.x, this.player.y);
      } else {
        this.audio?.cue?.("eat");
      }
      if (item.id === "camel_hump") {
        this.spawnDesertVfx?.("satiety_shield", this.player.x, this.player.y);
      }
      const edible = item.edible;
      if (edible.manureDietHours) this.player.manureDietHours = edible.manureDietHours;
      stack.count -= 1;
      if (stack.count <= 0) {
        this.inventory.removeSlot(area, index);
        if (
          this.selectedSlot &&
          this.selectedSlot.area === area &&
          this.selectedSlot.index === index
        ) {
          this.selectedSlot = null;
        }
      }

      if (edible.returnItem && !this.inventory.addItem(edible.returnItem, 1)) {
        this.spawnDrop(edible.returnItem, 1, this.player.tileX, this.player.tileY);
      }
      const previousSatiety = this.player.satiety;
      this.player.satiety = Math.min(this.player.maxSatiety, this.player.satiety + (edible.satiety || 0));
      if (previousSatiety < this.player.maxSatiety && this.player.satiety >= this.player.maxSatiety) {
        this.satietyGraceRemaining = CONFIG.SATIETY_GRACE_HOURS;
      }
      if (edible.healthRestore) {
        this.player.health = Math.min(this.player.maxHealth, this.player.health + edible.healthRestore);
      }
      let poisoned = false;
      let slowed = false;
      let hallucinated = false;
      let mushroomHallucinated = false;
      let clearedNegative = false;

      if (edible.poisonChance && Math.random() < edible.poisonChance) {
        if (edible.poisonDamage) {
          this.player.applyPoison(edible.poisonDamage, edible.poisonHours || 1, item);
          poisoned = true;
        }
        if (edible.slowFactor) {
          this.player.applySlow(edible.slowHours || 1, edible.slowFactor);
          slowed = true;
        }
      }
      if (edible.hallucinationHours) {
        this.player.applyHallucination(edible.hallucinationHours);
        hallucinated = true;
      }
      if (edible.mushroomHallucinationHours) {
        this.player.applyMushroomHallucination?.(edible.mushroomHallucinationHours);
        this.ensureMushroomPhantoms?.();
        mushroomHallucinated = true;
      }
      if (edible.clearNegative) {
        this.player.clearDebuffs?.();
        this.hallucinationPhantoms = [];
        const hasRealAggro = this.mobs?.some((mob) => (mob.monster || (this.isHardcore?.() && !mob.tamed)) && !Wilds._game?.MOB_TYPES?.[mob.type]?.noCombatMusic && !mob.dying && mob.aggro);
        if (!hasRealAggro) this.combatMusicUntil = 0;
        clearedNegative = true;
      }
      if (edible.speedBoostFactor && edible.speedBoostHours) {
        this.player.applySpeedBoost?.(edible.speedBoostHours, edible.speedBoostFactor);
      }
      if (edible.satietyLockHours) {
        this.player.applySatietyLock?.(edible.satietyLockHours);
      }

      if (clearedNegative) {
        this.showToast((edible.satiety ? "饱食度 +" + edible.satiety + " · " : "") + "已清除所有负面状态");
      } else if (edible.manureDietHours) {
        this.showToast("异食状态：未来一天只能食用动物粪便");
      } else if (edible.satietyLockHours) {
        this.showToast("饱食度 +" + (edible.satiety || 0) + " · 饱腹保证：未来" + edible.satietyLockHours + "小时不掉饱食度");
      } else if (edible.speedBoostFactor && edible.speedBoostHours) {
        this.showToast((edible.healthRestore ? "生命 +" + edible.healthRestore + " · " : "") +
          "移速提升" + Math.round((edible.speedBoostFactor - 1) * 100) + "%（持续" + edible.speedBoostHours + "小时）");
      } else if (slowed) {
        this.showToast(edible.indigestion ? "消化不良：移动速度降低50%，持续2小时" : "食物中毒：速度大幅降低");
      } else if (poisoned) {
        this.showToast("食物中毒了");
      } else if (edible.healthDamage) {
        this.showToast("食用" + item.name + "：生命 -" + edible.healthDamage);
      } else if (edible.kills) {
        this.showToast("真的可以吃吗…");
      } else if (mushroomHallucinated) {
        const parts = [];
        if (edible.satiety) parts.push("饱食度 +" + edible.satiety);
        if (edible.healthRestore) parts.push("生命 +" + edible.healthRestore);
        this.showToast((parts.length ? parts.join("，") + " · " : "") + "蘑菇幻觉：幻影怪物正在靠近，持续" + edible.mushroomHallucinationHours + "小时");
      } else if (hallucinated) {
        const parts = [];
        if (edible.satiety) parts.push("饱食度 +" + edible.satiety);
        if (edible.healthRestore) parts.push("生命 +" + edible.healthRestore);
        this.showToast((parts.length ? parts.join("，") + " · " : "") + "幻觉：操作颠倒，持续" + edible.hallucinationHours + "小时");
      } else if (edible.healthRestore) {
        this.showToast((edible.satiety ? "饱食度 +" + edible.satiety + "，" : "") + "生命 +" + edible.healthRestore);
      } else {
        this.showToast("饱食度 +" + edible.satiety);
      }

      if (edible.healthDamage) {
        this.player.takeDamage(edible.healthDamage, { type: "food", name: item.name, itemId: item.id });
        if (this.audio) this.audio.playPlayerHurt();
      }
      if (edible.kills) this.player.takeDamage(this.player.health, { type: "food", name: item.name, itemId: item.id });
      if (this.player.health <= 0) this.die();

      this.suppressSlotClickUntil = performance.now() + 500;
      this.renderInventory();
      this.syncHeldStats();
      this.hideItemDetails();
    },

    showToast(text, duration = 2200) {
      if (!this.gameToast) return;
      this.gameToast.textContent = text;
      this.gameToast.hidden = false;
      if (this.toastTimer) window.clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => {
        this.gameToast.hidden = true;
        this.toastTimer = 0;
      }, duration);
    },

    hideItemDetails() {
      if (!this.itemDetail) return;
      this.itemDetail.hidden = true;
      if (this.itemDetailTimer) {
        window.clearTimeout(this.itemDetailTimer);
        this.itemDetailTimer = 0;
      }
    },

    buildRecipes() {
      if (!this.recipeList) return;
      this.renderRecipes();
    },

    renderRecipes() {
      if (!this.recipeList) return;
      const visible = Wilds.RECIPES.filter(recipe => Object.keys(recipe.costs).some(id => this.inventory.countItem(id) > 0));
      const scroll = this.recipeList.scrollTop;
      this.recipeList.replaceChildren();
      this.recipeDetail.replaceChildren();
      if (!visible.length) {
        this.recipeList.innerHTML = '<p class="recipe-empty">没有持有相关材料的配方</p>';
        this.recipeDetail.textContent = "收集材料后，可在这里查看配方。";
        return;
      }
      for (const recipe of visible) {
        const item = Wilds.ITEMS[recipe.output], available = this.inventory.hasMaterials(recipe.costs);
        const card = document.createElement("button");
        card.type = "button";
        card.className = "recipe-card " + (available ? "is-available" : "is-unavailable");
        card.dataset.recipe = recipe.id;
        card.innerHTML = Wilds.itemIcon(item) + '<span class="recipe-name">' + item.name + "</span>";
        this.recipeList.appendChild(card);
      }
      const selected = visible.find(r => r.id === this.selectedRecipe) || visible.find(r => this.inventory.hasMaterials(r.costs)) || visible[0];
      this.showRecipeDetails(selected.id);
      this.recipeList.scrollTop = scroll;
    },

    showRecipeDetails(recipeId) {
      const recipe = Wilds.RECIPES.find(r => r.id === recipeId);
      if (!recipe) return;
      this.selectedRecipe = recipeId;
      for (const card of this.recipeList.querySelectorAll(".recipe-card")) {
        card.setAttribute("aria-pressed", String(card.dataset.recipe === recipeId));
      }
      const item = Wilds.ITEMS[recipe.output];
      const rows = Object.entries(recipe.costs).map(([id, need]) => {
        const have = this.inventory.countItem(id), ingredient = Wilds.ITEMS[id];
        return '<div class="ingredient">' + Wilds.itemIcon(ingredient) + "<span>" + ingredient.name +
          '</span><b class="' + (have < need ? "missing" : "") + '">' + have + " / " + need + "</b></div>";
      });
      this.recipeDetail.innerHTML = '<div class="craft-title">' + Wilds.itemIcon(item) + "<h3>" + item.name +
        (recipe.count > 1 ? " × " + recipe.count : "") + "</h3></div><p>" + item.description +
        "</p><h4>合成材料 · 持有 / 需要</h4>" + rows.join("") +
        '<button type="button" class="craft-button" data-recipe="' + recipe.id + '">制作</button>';
      const button = this.recipeDetail.querySelector("button");
      button.disabled = !this.inventory.hasMaterials(recipe.costs);
      if (button.disabled) button.textContent = "材料不足";
      this.recipeDetail.scrollTop = 0;
    },

    craftRecipe(recipeId) {
      const recipe = Wilds.RECIPES.find((entry) => entry.id === recipeId);
      if (!recipe) return;
      const result = this.inventory.craft(recipe);
      const output = this.inventory.itemDefinition(recipe.output);

      if (result.ok) {
        if (this.audio) this.audio.playCraftSuccess();
        this.workbenchFeedback.textContent = "制作成功：" + (output ? output.name : recipe.output);
        this.renderInventory();
        this.syncHeldStats();
        this.hideItemDetails();
        return;
      }

      if (this.audio) this.audio.playCraftFail();
      if (result.reason === "space") {
        this.workbenchFeedback.textContent = "背包空间不足";
      } else {
        this.workbenchFeedback.textContent = "材料不足";
      }
      this.renderRecipes();
    },

    openWorkbench() {
      if (!this.openGamePanel("workbench")) return;
      this.workbenchFeedback.textContent = "";
      this.renderRecipes();
    },

    closeWorkbench() {
      this.closeGamePanel("workbench");
    },

    openStorage(object) {
      if (!this.openGamePanel("storage")) return;
      this.panelSelection = null;
      this.storageObject = object;
      if (object === this.world?.dungeon?.chest) this.audio?.field?.firstChest(object);
      this.renderStorage();
    },

    closeStorage() {
      this.closeGamePanel("storage");
    },

    createItemButton(stack, label, onClick, selection = null) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "inv-slot";
      button.setAttribute("aria-label", label);
      if (selection) {
        button.dataset.selectionKey = selection;
        button.classList.toggle("is-selected", this.panelSelection === selection);
        button.setAttribute("aria-pressed", String(this.panelSelection === selection));
      }
      if (!stack) return button;
      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item) return button;
      button.innerHTML = item.icon;
      button.title = item.name + "：" + item.description;
      button.addEventListener("pointerenter", () => {
        this.showItemDetails(stack, true);
        window.clearTimeout(this.itemDetailTimer);
        this.itemDetailTimer = 0;
      });
      button.addEventListener("pointerleave", () => this.hideItemDetails());
      button.setAttribute("aria-label", item.name + " × " + stack.count);
      if (stack.count > 1) {
        const count = document.createElement("span");
        count.className = "slot-count";
        count.textContent = String(stack.count);
        button.appendChild(count);
      }
      button.addEventListener("click", () => {
        if (selection) {
          this.panelSelection = selection;
          for (const grid of [this.chestGrid, this.chestEquipmentGrid, this.chestBackpackGrid, this.furnaceEquipmentGrid, this.furnaceBackpackGrid]) {
            if (!grid) continue;
            for (const slot of grid.children) {
              const active = slot.dataset.selectionKey === selection;
              slot.classList.toggle("is-selected", active);
              slot.setAttribute("aria-pressed", String(active));
            }
          }
        }
        onClick();
      });
      return button;
    },

    canAddToArray(array, itemId, amount) {
      const max = this.inventory.maxStackFor(itemId);
      let room = 0;
      for (const stack of array) {
        if (!stack) room += max;
        else if (stack.itemId === itemId) room += Math.max(0, max - stack.count);
        if (room >= amount) return true;
      }
      return room >= amount;
    },

    addToArray(array, stack) {
      if (!this.canAddToArray(array, stack.itemId, stack.count)) return false;
      const max = this.inventory.maxStackFor(stack.itemId);
      let remaining = stack.count;
      for (const target of array) {
        if (target && target.itemId === stack.itemId && target.count < max) {
          const added = Math.min(max - target.count, remaining);
          target.count += added;
          remaining -= added;
        }
        if (remaining <= 0) break;
      }
      for (let i = 0; i < array.length && remaining > 0; i += 1) {
        if (!array[i]) {
          const added = Math.min(max, remaining);
          array[i] = {
            itemId: stack.itemId,
            count: added,
            ...(stack.durability !== undefined ? { durability: stack.durability } : {}),
            ...(stack.skillReadyAt ? { skillReadyAt: stack.skillReadyAt } : {}),
          };
          remaining -= added;
        }
      }
      return remaining === 0;
    },

    renderStorage() {
      if (!this.storageObject || !this.storageObject.storage) return;
      this.chestGrid.replaceChildren();
      for (let i = 0; i < 32; i += 1) {
        const stack = this.storageObject.storage[i];
        this.chestGrid.appendChild(this.createItemButton(stack, "储物箱格子 " + (i + 1), () => {
          if (!stack) return;
          if (!this.canAddToBackpack(stack.itemId, stack.count)) {
            this.showToast("背包空间不足");
            return;
          }
          if (this.inventory.maxStackFor(stack.itemId) === 1) this.inventory.addEquipment(stack.itemId, stack.durability, stack.skillReadyAt);
          else this.addToBackpack(stack.itemId, stack.count);
          this.storageObject.storage[i] = null;
          this.audio?.cue?.(stack.itemId === "ancient_gem" ? "relic" : "pickup");
          this.renderStorage();
          this.renderInventory();
        }, "storage:chest:" + i));
      }

      for (const [area, grid, label] of [["equipment", this.chestEquipmentGrid, "装备栏"], ["backpack", this.chestBackpackGrid, "背包"]]) {
        grid.replaceChildren();
        const slots = this.inventory.getSlots(area);
        for (let i = 0; i < slots.length; i++) {
          grid.appendChild(this.createItemButton(slots[i], label + "格子 " + (i + 1), () => this.storeInventorySlot(area, i), "storage:" + area + ":" + i));
        }
      }
    },

    storeInventorySlot(area, index) {
      if (this.paused || !this.storageOpen || !this.storageObject?.storage) return false;
      const stack = this.inventory.getSlot(area, index);
      if (!stack) return false;
      if (!this.addToArray(this.storageObject.storage, stack)) {
        this.showToast("储物箱空间不足");
        return false;
      }
      this.inventory.removeSlot(area, index);
      this.swapSelection = null;
      this.hideItemDetails();
      this.renderStorage();
      this.renderInventory();
      this.syncHeldStats();
      return true;
    },

    openFurnace(object) {
      if (!this.openGamePanel("furnace")) return;
      this.panelSelection = null;
      this.furnaceObject = object;
      this.renderFurnace();
    },

    closeFurnace() {
      this.closeGamePanel("furnace");
    },

    renderFurnace() {
      if (!this.furnaceObject) return;
      this.furnaceFuel.textContent = String(this.furnaceObject.fuel || 0);
      this.furnaceBackpackGrid.replaceChildren();
      this.furnaceEquipmentGrid.replaceChildren();

      const renderArea = (area, grid) => {
        const slots = this.inventory.getSlots(area);
        for (let i = 0; i < slots.length; i += 1) {
          const stack = slots[i];
          const button = this.createItemButton(
            stack,
            "熔炼炉" + (area === "equipment" ? "装备栏" : "背包") + "格子 " + (i + 1),
            () => this.useFurnaceSlot(area, i),
            "furnace:" + area + ":" + i
          );
          grid.appendChild(button);
        }
      };

      renderArea("equipment", this.furnaceEquipmentGrid);
      renderArea("backpack", this.furnaceBackpackGrid);
    },

    useFurnaceSlot(area, index) {
      if (!this.furnaceObject) return;
      const stack = this.inventory.getSlot(area, index);
      if (!stack) return;
      const input = this.inventory.itemDefinition(stack.itemId);

      if (input?.furnaceFuel > 0) {
        stack.count -= 1;
        if (stack.count <= 0) this.inventory.removeSlot(area, index);
        this.furnaceObject.fuel = (this.furnaceObject.fuel || 0) + input.furnaceFuel;
        this.furnaceFeedback.textContent = input.name + " +" + input.furnaceFuel;
        this.renderFurnace();
        this.renderInventory();
        return;
      }

      if (!this.furnaceObject.fuel) {
        this.furnaceFeedback.textContent = "需要小煤块";
        return;
      }

      const output = input?.smeltsTo ?? "strange_waste";
      if (!this.canAddToBackpack(output, 1)) {
        this.furnaceFeedback.textContent = "背包空间不足";
        return;
      }

      stack.count -= 1;
      if (stack.count <= 0) this.inventory.removeSlot(area, index);
      this.furnaceObject.fuel -= 1;
      this.audio?.cue?.("furnace", this.furnaceObject);
      this.addToBackpack(output, 1);
      const item = this.inventory.itemDefinition(output);
      this.furnaceFeedback.textContent = "熔炼完成：" + item.name;
      this.audio?.playCraftSuccess();
      this.renderFurnace();
      this.renderInventory();
    },

    openStele() {
      if (!this.openGamePanel("stele")) return;
      this.steleTitle.textContent = "夸赞斌神的石碑";
      this.steleText.textContent = Wilds.STELE_TEXT;
    },

    closeStele() {
      this.closeGamePanel("stele");
    },

    tileInFront(distance) {
      const deltas = {
        up: [0, -1],
        down: [0, 1],
        left: [-1, 0],
        right: [1, 0],
      };
      const [dx, dy] = deltas[this.player.facing] || deltas.down;
      return {
        tx: this.player.tileX + dx * distance,
        ty: this.player.tileY + dy * distance,
      };
    },

    dropInventoryStack(area, index) {
      const stack = this.inventory.getSlot(area, index);
      if (!stack) return;

      if (stack.itemId === "lucian_holy_gun" && this.skillCooldownRemaining(stack) > 0) {
        this.showToast("圣枪冷却中，无法丢弃");
        return;
      }

      const dropTile = this.tileInFront(2);
      this.audio?.cue?.("drop");
      this.inventory.removeSlot(area, index);

      if (
        this.selectedSlot &&
        this.selectedSlot.area === area &&
        this.selectedSlot.index === index
      ) {
        this.selectedSlot = null;
      }

      this.spawnDrop(stack.itemId, stack.count, dropTile.tx, dropTile.ty, stack.durability, stack.skillReadyAt, { requireExit: true });
      this.renderInventory();
      this.syncHeldStats();
      this.hideItemDetails();
    },

    openBackpack() {
      if (!this.openGamePanel("backpack")) return;
      this.swapSelection = null;
      this.renderInventory();
      this.bagButton.setAttribute("aria-expanded", "true");
    },

    closeBackpack() {
      this.closeGamePanel("backpack");
    },

    selectCreationScroll() {
      const slots = this.inventory.getSlots("equipment");
      const index = slots.findIndex((stack) => stack && stack.itemId === "creation_scroll");
      if (index < 0) return;
      this.selectedSlot = { area: "equipment", index };
      this.renderSelection();
      this.syncHeldStats();
    },

    canAddToBackpack(itemId, amount) {
      const max = this.inventory.maxStackFor(itemId);
      let room = 0;
      for (const area of ["equipment", "backpack"]) {
        for (const stack of this.inventory.getSlots(area)) {
          if (!stack) room += max;
          else if (stack.itemId === itemId) room += Math.max(0, max - stack.count);
          if (room >= amount) return true;
        }
      }
      return room >= amount;
    },

    addToBackpack(itemId, amount) {
      return this.inventory.addItem(itemId, amount) >= amount;
    },

    // The creation scroll converts 3 wood into a workbench. It is the only
    // way to get a workbench at game start; equipment priority puts it in a
    // free equipment slot first.
    useCreationScroll() {
      if (this.inventory.countItem("wood") < 3) {
        this.showToast("需要三个木材");
        return;
      }
      if (!this.canAddToBackpack("workbench", 1)) {
        this.showToast("背包空间不足");
        return;
      }
      this.inventory.removeItem("wood", 3);
      this.addToBackpack("workbench", 1);
      this.showToast("获得工具箱");
      this.renderInventory();
      this.syncHeldStats();
    },
  });
})();
