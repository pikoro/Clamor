import type React from 'react';
import { create } from 'zustand';

export type ModalType =
  | null
  | 'create_guild'
  | 'create_channel'
  | 'edit_channel'
  | 'invite'
  | 'guild_settings'
  | 'user_settings'
  | 'quick_switcher'
  | 'admin_dashboard';

export type RightDrawerType = 'members' | 'search' | 'pins' | 'thread' | null;

export interface ContextMenuItem {
  id: string;
  label?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
  checked?: boolean;
  onClick?: () => void | Promise<void>;
}

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
  quickReactions?: {
    emojis: string[];
    onSelect: (emoji: string) => void | Promise<void>;
  };
}

interface UIState {
  modal: ModalType;
  modalPayload: any;
  rightDrawer: RightDrawerType;
  mobileNavOpen: boolean;
  contextMenu: ContextMenuState | null;
  openModal: (modal: ModalType, payload?: any) => void;
  closeModal: () => void;
  setRightDrawer: (drawer: RightDrawerType) => void;
  toggleRightDrawer: (drawer: Exclude<RightDrawerType, null>) => void;
  setMobileNavOpen: (open: boolean) => void;
  toggleMobileNav: () => void;
  openContextMenu: (
    e: React.MouseEvent,
    items: ContextMenuItem[],
    quickReactions?: ContextMenuState['quickReactions']
  ) => void;
  closeContextMenu: () => void;
}

const isWideScreen = () => typeof window !== 'undefined' && window.innerWidth >= 1024;

export const useUIStore = create<UIState>((set) => ({
  modal: null,
  modalPayload: null,
  rightDrawer: isWideScreen() ? 'members' : null,
  mobileNavOpen: false,
  contextMenu: null,
  openModal: (modal, payload = null) =>
    set({ modal, modalPayload: payload, contextMenu: null, mobileNavOpen: false }),
  closeModal: () => set({ modal: null, modalPayload: null }),
  setRightDrawer: (drawer) => set({ rightDrawer: drawer }),
  toggleRightDrawer: (drawer) =>
    set((s) => ({ rightDrawer: s.rightDrawer === drawer ? null : drawer, mobileNavOpen: false })),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  toggleMobileNav: () => set((s) => ({ mobileNavOpen: !s.mobileNavOpen })),
  openContextMenu: (e, items, quickReactions) => {
    e.preventDefault();
    e.stopPropagation();
    set({
      contextMenu: {
        x: e.clientX,
        y: e.clientY,
        items,
        quickReactions,
      },
    });
  },
  closeContextMenu: () => set({ contextMenu: null }),
}));
