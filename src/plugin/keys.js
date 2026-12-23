/*
 * Clicks and keys in the reader. A click outside a tooltip with choices closes
 * it; Escape closes it; the number keys choose; modifier keys bring tooltips up
 * and take them away (see _onModifierKey).
 */

Object.assign(AbbreviationHelper, {
    modifierState: { shift: false, ctrl: false, alt: false, meta: false },

    // The modifier each key sets, named as the settings name them.
    MODIFIER_KEYS: { Shift: 'shift', Control: 'ctrl', Alt: 'alt', Meta: 'meta' },

    /** Record which modifiers are down, from any mouse or keyboard event. */
    _updateModifierState(event) {
        if (!event) return;
        this.modifierState = {
            shift: !!event.shiftKey,
            ctrl: !!event.ctrlKey,
            alt: !!event.altKey,
            meta: !!event.metaKey
        };
    },

    /**
     * True when the configured modifier for a feature is satisfied.
     *
     * On macOS the 'ctrl' setting accepts Command as well as Control, so one
     * stored preference behaves as each platform names it and a profile
     * moved between machines needs no change. Elsewhere Meta is the Windows
     * or Super key, which opens the Start menu or the desktop's overview when
     * let go, and only Ctrl counts.
     */
    _modifierSatisfied(which) {
        const name = String(which || 'none');
        if (name === 'none') return true;
        const m = this.modifierState || {};
        if (name === 'ctrl') return !!(m.ctrl || (m.meta && this._isMac()));
        return !!m[name];
    },

    _databaseLinksCurrentlyAllowed() {
        if (!this.databaseLinksEnabled) return false;
        return this._modifierSatisfied(this.databaseLinksModifier);
    },

    _onReaderClick(doc, event) {
        try {
            const tip = doc.getElementById('abbreviation-helper-tooltip');
            if (tip && event.target && tip.contains(event.target)) {
                // Allow database links to receive the click.  Do not hide here;
                // the link handler may call Zotero.launchURL.
                this._cancelHoverHide();
                return;
            }
        } catch (e) {}
        // Clicking anywhere else, in this page or another, dismisses a tooltip
        // with choices, so it cannot linger; a plain one goes with its word.
        if (this.hoverInteractiveTooltip) this._forgetHover(this.hoverPinnedDoc || doc);
    },

    _onReaderKeyDown(doc, event) {
        // Keys that are part of composing a character (an input method, a
        // dead key) are not shortcuts.
        if (!event || event.isComposing) return;
        if (this.MODIFIER_KEYS[event.key]) {
            this._onModifierKey(doc, event, true);
            return;
        }
        // The tooltip may be in another page of the reader than the one with
        // the keyboard focus (the PDF view and its Reading Mode).
        const tipDoc = this.hoverPinnedDoc || doc;
        if (event.key === 'Escape') {
            this._forgetHover(tipDoc);
            return;
        }
        this._chooseByNumber(event, this._windowOf(doc));
    },

    _onReaderKeyUp(doc, event) {
        if (!event || !this.MODIFIER_KEYS[event.key]) return;
        // On Windows and Linux, letting go of Alt on its own moves the
        // keyboard to the menu bar, which would then take the number pressed
        // next. Not when Alt was held for a tooltip still on screen.
        if (event.key === 'Alt' && this._tooltipShownWith('alt') && event.preventDefault) event.preventDefault();
        this._onModifierKey(doc, event, false);
    },

    /**
     * A modifier went down or up: redraw the tooltip, whose kind depends on
     * it (database links while Shift is held, say). Only a real change
     * redraws it, so a held key, which repeats its key-down, does not rebuild
     * the tooltip again and again. A tooltip the pointer is on stays as it
     * is, so its choices can still be made after the key is let go.
     */
    _onModifierKey(doc, event, down) {
        if (this._stopped || !this._anyTooltipOn()) return;
        // Shift pressed for a capital in an annotation, a note or a search
        // box is typing, not a request for a tooltip at the pointer. Letting
        // go is always followed, so nothing stays shown.
        if (down && this._typingInto(event.target)) return;
        const before = JSON.stringify(this.modifierState);
        this._updateModifierState(event);
        // The key itself is not reliably reflected in the event's flags yet.
        this.modifierState[this.MODIFIER_KEYS[event.key]] = down;
        if (JSON.stringify(this.modifierState) !== before && !this._pointerOnTooltip) {
            this._refreshHoverFromLastState(doc || this.hoverPinnedDoc);
        }
    },

    _onReaderBlur(doc) {
        this._clearHoverIntent();
        const before = JSON.stringify(this.modifierState);
        this.modifierState = { shift: false, ctrl: false, alt: false, meta: false };
        if (JSON.stringify(this.modifierState) !== before && !this._pointerOnTooltip) this._refreshHoverFromLastState(doc);
    },

    /**
     * 1-9 and 0 (the tenth) choose from a tooltip with choices (database
     * links, uses); a tooltip with only a meaning leaves the keys alone.
     * This is the reliable way to choose when the reader makes clicking
     * hard. Called from the main window first and from the page, so a
     * number already taken (its default prevented) is left alone, as is one
     * pressed in another window than the tooltip's.
     */
    _chooseByNumber(event, window) {
        if (!event || event.defaultPrevented || event.isComposing) return;
        // Keys typed into a text field (an annotation comment, the search
        // box) are never taken.
        if (this._typingInto(event.target)) return;
        const tipDoc = this.hoverPinnedDoc;
        if (!this.hoverInteractiveTooltip || !tipDoc || !this._isHoverTooltipVisible(tipDoc)) return;
        const itsWindow = this._windowOf(tipDoc);
        if (window && itsWindow && window !== itsWindow) return;
        // The physical key counts, not the character it types, so the
        // shortcut works on every layout: with Shift held, the "1" key types
        // "!" on a German keyboard, and without it "&" on a French one.
        const digit = /^[0-9]$/.test(String(event.key || '')) ? event.key
            : (/^(?:Digit|Numpad)([0-9])$/.exec(String(event.code || '')) || [])[1];
        if (!digit || !this._numberKeyIsOurs(event)) return;

        const choose = this.activeChoices[digit === '0' ? 9 : Number(digit) - 1];
        if (!choose) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        // A key held down repeats; one press opens one page.
        if (!event.repeat) choose();
    },

    /**
     * May a number pressed with these modifiers choose? With none, yes, and
     * with Shift, which some layouts need to type a digit at all (French).
     * With Ctrl, Cmd or Alt, only while that is the key showing the tooltip:
     * the number is then meant for it, and taken before Zotero switches tabs
     * (Ctrl/Cmd+1-9) or the reader its tools (Alt+1-8). Any other such
     * combination stays Zotero's. Outside macOS, AltGr (reported as Ctrl
     * and Alt together on Windows) types a character, "@" with 0 on a
     * French keyboard, and the Windows or Super key is never ours.
     */
    _numberKeyIsOurs(event) {
        if (!this._isMac() && typeof event.getModifierState === 'function' && event.getModifierState('AltGraph')) return false;
        const held = [];
        if (event.ctrlKey || (event.metaKey && this._isMac())) held.push('ctrl');
        else if (event.metaKey) return false;
        if (event.altKey) held.push('alt');
        const showing = this._keysShowing();
        return held.every(key => showing.includes(key));
    },

    /** The keys held now that show a tooltip switched on. */
    _keysShowing() {
        return [[this.hoverEnabled, this.tooltipModifier], [this.databaseLinksEnabled, this.databaseLinksModifier],
            [this.usesEnabled, this.usesModifier]]
            .filter(([on, key]) => on && key !== 'none' && this._modifierSatisfied(key))
            .map(([, key]) => key);
    },

    /** Is a tooltip on screen, and is one of those switched on shown with this key? */
    _tooltipShownWith(key) {
        const uses = (this.hoverEnabled && this.tooltipModifier === key)
            || (this.databaseLinksEnabled && this.databaseLinksModifier === key)
            || (this.usesEnabled && this.usesModifier === key);
        return uses && !!this.hoverPinnedDoc && this._isHoverTooltipVisible(this.hoverPinnedDoc);
    },

    /** Is the key going into a text field or an editable element? */
    _typingInto(target) {
        try {
            const tag = target && target.tagName ? String(target.tagName).toLowerCase() : '';
            return tag === 'input' || tag === 'textarea' || tag === 'select' || !!(target && target.isContentEditable);
        } catch (e) {
            return false;
        }
    }
});
