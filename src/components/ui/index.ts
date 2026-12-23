/**
 * UI Components - WECARE.DIGITAL
 * Unified component exports
 */

export { default as Button } from './Button';
export type { ButtonVariant, ButtonSize, ButtonIcon } from './Button';

export { default as IconButton } from './IconButton';
export type { IconButtonSize } from './IconButton';

export { default as Spinner } from './Spinner';

export { default as Tabs } from './Tabs';
export type { TabItem } from './Tabs';

export { default as EmptyState } from './EmptyState';

export { default as Breadcrumbs } from './Breadcrumbs';

export { default as KeyboardShortcuts, useKeyboardShortcutsModal } from './KeyboardShortcuts';

export { default as Modal } from './Modal';

export { default as Pagination } from './Pagination';

export { default as Table } from './Table';

export { default as FilterToolbar } from './FilterToolbar';
export type { FilterToolbarProps } from './FilterToolbar';
export { default as QueryTable } from './QueryTable';
export type { QueryTableProps, QueryColumn, QueryTableExport } from './QueryTable';
export { default as PolicyTable } from './PolicyTable';
export type { PolicyTableProps, PolicyTableRow } from './PolicyTable';

/**
 * Layer 2 - our own menus. Popover is the positioning-and-dismissal primitive; Select is the
 * first consumer. Preserve native selection semantics and use the shared primitive
 * for new or migrated controlled pickers.
 */
export { default as Popover } from './Popover';
export type { PopoverProps, PopoverLayer, PopoverDismissReason } from './Popover';

export { default as Select } from './Select';
export type { SelectProps, SelectOption, SelectGroup } from './Select';

/**
 * The date / time / colour pickers, all on Popover. Each one EMITS AND ACCEPTS THE SAME STRING
 * ITS NATIVE COUNTERPART DOES - `YYYY-MM-DD`, `HH:MM`, `YYYY-MM-DDTHH:MM`, `#rrggbb` - which is
 * what keeps every migrated call site's state shape, payload and validation unchanged and makes
 * a revert per call site a two-line edit.
 */
export { default as DateField } from './DateField';
export type { DateFieldProps } from './DateField';

export { default as TimeField } from './TimeField';
export type { TimeFieldProps } from './TimeField';

export { default as DateTimeField } from './DateTimeField';
export type { DateTimeFieldProps } from './DateTimeField';

export { default as ColorField } from './ColorField';
export type { ColorFieldProps, ColorSwatch } from './ColorField';

export { default as WorkspaceSearchField } from './WorkspaceSearchField';
export { default as DataLoading } from './DataLoading';
export { ContextualFeedback, InlineFeedbackStatus, CopyAnnouncer } from './ContextualFeedback';

export { default as Checkbox } from './Checkbox';
export type { CheckboxProps } from './Checkbox';

export { default as ConsentField } from './ConsentField';
export type { ConsentFieldProps } from './ConsentField';

export { default as Radio } from './Radio';
export type { RadioProps } from './Radio';

export { default as ActionLink } from './ActionLink';
export type { ActionLinkProps, ActionLinkVariant } from './ActionLink';

export { default as ActionDisclosure } from './ActionDisclosure';
export type { ActionDisclosureProps } from './ActionDisclosure';

export { default as Switch } from './Switch';
export type { SwitchProps, SwitchAppearance } from './Switch';

export { default as SearchableLocationField } from './SearchableLocationField';
export type { SearchableLocationFieldProps, LocationSuggestion, LocationSearchStatus } from './SearchableLocationField';

export { useAsyncAction } from '../../hooks/useAsyncAction';
export type { AsyncActionOptions } from '../../hooks/useAsyncAction';

export { default as StatusBadge } from './StatusBadge';
export type { StatusBadgeProps, StatusTone } from './StatusBadge';
export { default as WorkspaceMetricGrid } from './WorkspaceMetricGrid';
export { default as WorkspaceDataRegion } from './WorkspaceDataRegion';
export { default as FieldFeedbackFrame, FieldGlyph } from './FieldFeedback';
export { default as ActionFeedbackNotice } from './ActionFeedbackNotice';
export { default as TextField } from './TextField';
export type { TextFieldProps } from './TextField';
