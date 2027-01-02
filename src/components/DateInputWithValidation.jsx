import { Input } from "./ui.jsx";
import {
  isValidDate,
  todayLocalISODate,
  fixBreedingDueTwoDigitYear,
  dateInputValue,
  DATE_WARN_INVALID,
  DATE_WARN_FUTURE_BIRTH,
} from "../lib/dateUtils.js";

export default function DateInputWithValidation({
  label,
  value,
  onValueChange,
  onChange,
  breedingDueTwoDigitYear,
  birthDate,
  style,
  ...rest
}) {
  const inputValue = dateInputValue(value);
  const invalid = value != null && value !== "" && !isValidDate(value);
  const futureBirth = Boolean(birthDate && inputValue && inputValue > todayLocalISODate());
  const notify = typeof onValueChange === "function" ? onValueChange : onChange;
  return (
    <div style={{ width: "100%", maxWidth: "100%", boxSizing: "border-box", ...style }}>
      <Input
        label={label}
        type="date"
        {...rest}
        value={inputValue}
        onChange={e => {
          let v = e.target.value;
          if (breedingDueTwoDigitYear) v = fixBreedingDueTwoDigitYear(v);
          if (typeof notify === "function") notify(v);
        }}
      />
      {(invalid || futureBirth) && (
        <div style={{ fontSize: "12px", color: "#c0392b", marginTop: "4px" }}>
          {invalid ? DATE_WARN_INVALID : DATE_WARN_FUTURE_BIRTH}
        </div>
      )}
    </div>
  );
}
