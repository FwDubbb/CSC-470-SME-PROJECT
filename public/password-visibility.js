// Show/hide controls change only how passwords are displayed, never their values.
export function setupPasswordVisibility(root) {
  const controls = [...root.querySelectorAll("[data-password-toggle]")].map((button) => ({
    button,
    input: root.getElementById(button.dataset.passwordToggle),
    label: button.dataset.passwordLabel,
  }));

  function setVisible(control, visible) {
    control.input.type = visible ? "text" : "password";
    control.button.textContent = visible ? "Hide" : "Show";
    control.button.setAttribute(
      "aria-label",
      `${visible ? "Hide" : "Show"} ${control.label}`,
    );
  }

  for (const control of controls) {
    control.button.addEventListener("click", () => {
      setVisible(control, control.input.type === "password");
    });
  }
  return function resetPasswordVisibility() {
    for (const control of controls) setVisible(control, false);
  };
}
