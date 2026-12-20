import NextImage from 'next/image';
import React from 'react';
import type { Message } from '../api/client';
import Table from './ui/Table';

export function flowResponseTitle ( message: Pick<Message, 'flowType' | 'flowCode'> ): string {
  const key = ( message.flowType || message.flowCode || '' ).toLowerCase();
  if ( [ 'customer_idea', 'wd-f002-leave-review', 'wd_idea', 'feedback', 'wd_rev', 'leave_review' ].includes( key ) ) return 'Leave Review';
  return key.replace( /^wd_/, '' ).replace( /_v\d+$/, '' ).replace( /_/g, ' ' ).replace( /\b\w/g, letter => letter.toUpperCase() ) || 'Submitted Form';
}

/** One readable response table and the files belonging to that submission. */
export default function FlowResponseDetails ( { flowAnswers = [], flowAttachments = [] }: Pick<Message, 'flowAnswers' | 'flowAttachments'> ) {
  return <>
    { flowAnswers.length === 0 && <p>Response details were not included in this message.</p> }
    { flowAnswers.length > 0 && <Table<{ _k: number; question: string; answer: string }> ariaLabel="Flow response answers" keyField="_k" data={ flowAnswers.map( ( row, _k ) => ( { _k, question: row.question, answer: row.answer } ) ) } columns={ [
      { key: 'question', header: 'Question', rowHeader: true, width: '38%', render: row => <span style={ { overflowWrap: 'anywhere' } }>{ row.question }</span> },
      { key: 'answer', header: 'Answer', render: row => <span style={ { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }>{ row.answer }</span> },
    ] } /> }
    { flowAttachments.length > 0 && <section aria-label="Flow attachments" style={ { marginTop: 12 } }>
      <strong>Attachments</strong>
      <ul style={ { listStyle: 'none', padding: 0, margin: '8px 0', display: 'flex', flexWrap: 'wrap', gap: 8 } }>
        { flowAttachments.map( ( attachment, index ) => {
          const url = ( attachment.url || '' ).startsWith( 'https://' ) ? attachment.url : '';
          const name = attachment.filename || `Attachment ${ index + 1 }`;
          const image = ( attachment.type || '' ).startsWith( 'image/' ) || /\.(png|jpe?g|gif|webp)(\?|$)/i.test( url || '' );
          return <li key={ index } style={ { maxWidth: '100%', overflowWrap: 'anywhere' } }>
            { url ? <a href={ url } target="_blank" rel="noopener noreferrer" style={ { display: 'flex', flexDirection: 'column', gap: 4 } }>
              { image && <NextImage unoptimized width={84} height={84} src={ url } alt={ name } style={ { width: 84, height: 84, objectFit: 'cover', borderRadius: 7 } } /> }
              <span>{ name }</span>
            </a> : <span>{ name } · Download unavailable</span> }
          </li>;
        } ) }
      </ul>
    </section> }
  </>;
}
