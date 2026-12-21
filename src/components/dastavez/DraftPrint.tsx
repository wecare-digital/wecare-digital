import React from 'react';
import DocumentPrint from '../documents/DocumentPrint';

export default function DraftPrint({text,title}:{text:string;title:string}){
  return <DocumentPrint text={text} title={title} category="DRAFT FOR REVIEW"
    notice="For review only. This draft does not provide legal advice."/>;
}
