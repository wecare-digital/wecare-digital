import React from 'react';
import styles from './HospitalAssistanceKnowledge.module.css';


export default function HospitalAssistanceKnowledge (): React.ReactElement {
  return <aside className={ styles.knowledge } aria-labelledby="ay-knowledge-title" tabIndex={ 0 }>
    <h2 id="ay-knowledge-title">Previous requests</h2>
    <p>Keep your request reference. A receipt does not confirm a hospital appointment.</p>
    <p>Contact the hospital directly to confirm your appointment before travelling.</p>
  </aside>;
}
