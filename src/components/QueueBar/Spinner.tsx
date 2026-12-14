import styles from './Spinner.module.css';

/** A knight that turns slowly, like a small hologram: shows that the analysis is working. */
export function Spinner({ still = false }: { still?: boolean }) {
  return (
    <span className={`${styles.stage} ${still ? styles.still : ''}`} aria-hidden="true">
      <span className={styles.piece}>♞</span>
    </span>
  );
}
