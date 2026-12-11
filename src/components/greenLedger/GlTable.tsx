/**
 * Green Ledger report table. Wraps ui/Table in its public appearance and keeps the
 * `.gl-table` classes the report styles and print rules target.
 */

import React from 'react';
import Table from '../ui/Table';

export interface GlColumn<T> {
  header: string;
  rowHeader?: boolean;
  render: ( row: T ) => React.ReactNode;
}

interface Props<T> {
  label: string;
  data: T[];
  columns: GlColumn<T>[];
  hideHeader?: boolean;
  tableClassName?: string;
}

function GlTable<T> ( { label, data, columns, hideHeader, tableClassName = 'gl-table' }: Props<T> ) {
  return (
    <Table<{ _k: number; row: T }>
      appearance="public"
      ariaLabel={ label }
      caption={ label }
      captionClassName="gl-sr"
      tableClassName={ columns.length > 3 ? `${ tableClassName } gl-table-wide gl-cols-${ Math.min( columns.length, 8 ) }` : tableClassName }
      regionClassName="gl-table-wrap"
      hideHeader={ hideHeader }
      keyField="_k"
      data={ data.map( ( row, _k ) => ( { _k, row } ) ) }
      columns={ columns.map( ( c, i ) => ( {
        key: String( i ),
        header: c.header,
        rowHeader: c.rowHeader,
        render: ( { row } ) => c.render( row ),
      } ) ) } />
  );
}

export default GlTable;
