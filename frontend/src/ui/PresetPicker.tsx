import type { DemoPreset } from "../api/types.js";

type PresetPickerProps = {
  presets: DemoPreset[];
  selected: string;
  disabled: boolean;
  legend?: string;
  onSelect: (id: string) => void;
};

/** One button per reproducible prompt. The long preset is the budget limit test. */
export function PresetPicker({
  presets,
  selected,
  disabled,
  legend = "Choose a prompt",
  onSelect,
}: PresetPickerProps) {
  return (
    <fieldset className="preset-picker" disabled={disabled}>
      <legend className="preset-legend">{legend}</legend>
      <div className="preset-grid" data-tour="presets">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset-card${preset.id === selected ? " active" : ""}`}
            onClick={() => onSelect(preset.id)}
            disabled={disabled}
            aria-pressed={preset.id === selected}
          >
            <span className="preset-label">{preset.label}</span>
            <span className="preset-detail">{preset.detail}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
