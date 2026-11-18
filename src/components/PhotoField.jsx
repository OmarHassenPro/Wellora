import { useEffect, useState } from "react";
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
}) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file) return;
    const source = URL.createObjectURL(file);
    setPreview(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return (
    <div className="photo-field">
      <Field
        label={label}
        name={name}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => onChange(event.target.files[0] || null)}
        hint="JPEG, PNG or WebP up to 8 MB."
      />
      {file && preview && (
        <img
          src={preview}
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
        <button type="button" className="text-button" onClick={onRemove}>
          Remove photo
        </button>
      )}
    </div>
  );
}
