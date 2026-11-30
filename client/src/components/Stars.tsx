export function Stars({ value }: { value: number }) {
  return (
    <span className="stars" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <i
          key={i}
          className={`ti ${value >= i ? 'ti-star-filled' : value >= i - 0.5 ? 'ti-star-half-filled' : 'ti-star'}`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export function StarInput({ value, onChange, disabled }: { value: number; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <div className="star-input" role="radiogroup" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={`${i} ${i === 1 ? 'star' : 'stars'}`}
          className={i <= value ? 'on' : ''}
          onClick={() => onChange(i)}
          disabled={disabled}
        >
          <i className={`ti ${i <= value ? 'ti-star-filled' : 'ti-star'}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}