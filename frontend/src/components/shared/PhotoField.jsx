import { useEffect, useRef, useState } from "react";
import { Field, Photo } from "./UI";

export default function PhotoField({
  name,
  file,
  onChange,
  crop,
  onCrop,
  existing,
  onRemove,
  label = "Optional photo",
  error,
}) {
  const [preview, setPreview] = useState(null);
  const input = useRef(null);
  useEffect(() => {
    if (!file) return;
    const source = URL.createObjectURL(file);
    setPreview({ file, source });
    // Release the preview URL when the file changes or the field closes.
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return (
    <div className="photo-field">
      <Field
        ref={input}
        label={label}
        name={name}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => onChange(event.target.files[0] || null)}
        hint="JPEG, PNG or WebP up to 8 MB."
        error={error}
      />
      {file && preview?.file === file && (
        <img
          src={preview.source}
          className={`photo-preview${crop ? " square-crop" : ""}`}
          alt="Selected photo preview"
        />
      )}
      {file && onCrop && (
        <label className="check-label">
          <input
            type="checkbox"
            checked={crop}
            onChange={(event) => onCrop(event.target.checked)}
          />{" "}
          Centre crop to a square
        </label>
      )}
      {!file && existing && (
        <Photo id={existing} className="photo-preview" alt="Saved photo" />
      )}
      {(file || existing) && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            // Reset the input so selecting the same photo fires another change.
            if (input.current) input.current.value = "";
            onRemove();
            input.current?.focus();
          }}
        >
          Remove photo
        </button>
      )}
    </div>
  );
}
