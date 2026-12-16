/**
 * Keyboard Shortcuts Modal - WECARE.DIGITAL
 * Shows available keyboard shortcuts
 */

import React, { useEffect, useState } from 'react';
import Modal from './Modal';

interface Shortcut {
  keys: string[];
  description: string;
  category: string;
}

const SHORTCUTS: Shortcut[] = [
  // Navigation
  { keys: ['Ctrl', 'K'], description: 'Open search', category: 'Navigation' },
  { keys: ['Alt', 'Shift', 'M'], description: 'Focus page content', category: 'Navigation' },
  { keys: ['/'], description: 'Focus search', category: 'Navigation' },
  { keys: ['Esc'], description: 'Close modal / Clear search', category: 'Navigation' },
  
  // Actions
  { keys: ['Ctrl', 'S'], description: 'Save (in forms)', category: 'Actions' },
  { keys: ['Ctrl', 'Enter'], description: 'Submit / Send', category: 'Actions' },
  
  // Help
  { keys: ['?'], description: 'Show keyboard shortcuts', category: 'Help' },
];

interface KeyboardShortcutsProps {
  isOpen: boolean;
  onClose: () => void;
}

const KeyboardShortcuts: React.FC<KeyboardShortcutsProps> = ({ isOpen, onClose }) => {
  // ui/Modal owns Escape, the focus trap and its return, and the scroll lock through the
  // shared overlay stack (src/lib/overlayStack.ts).
  // Group shortcuts by category
  const categories = SHORTCUTS.reduce((acc, shortcut) => {
    if (!acc[shortcut.category]) acc[shortcut.category] = [];
    acc[shortcut.category].push(shortcut);
    return acc;
  }, {} as Record<string, Shortcut[]>);
  
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Keyboard Shortcuts" size="md"
      footer={<span className="shortcuts-hint">Press <kbd>?</kbd> to toggle this panel</span>}>
      <div className="shortcuts-content">
        {Object.entries(categories).map(([category, shortcuts]) => (
          <div key={category} className="shortcuts-category">
            <h3 className="shortcuts-category-title">{category}</h3>
            <ul className="shortcuts-list">
              {shortcuts.map((shortcut, index) => (
                <li key={index} className="shortcuts-item">
                  <span className="shortcuts-description">{shortcut.description}</span>
                  <span className="shortcuts-keys">
                    {shortcut.keys.map((key, i) => (
                      <React.Fragment key={i}>
                        <kbd className="shortcuts-key">{key}</kbd>
                        {i < shortcut.keys.length - 1 && <span className="shortcuts-plus">+</span>}
                      </React.Fragment>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      
    </Modal>
  );
};
export default KeyboardShortcuts;

// Hook to manage keyboard shortcuts modal
export function useKeyboardShortcutsModal() {
  const [isOpen, setIsOpen] = useState(false);
  
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if typing in input
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }
      
      if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setIsOpen(prev => !prev);
      }
    };
    
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);
  
  return { isOpen, setIsOpen, open: () => setIsOpen(true), close: () => setIsOpen(false) };
}
