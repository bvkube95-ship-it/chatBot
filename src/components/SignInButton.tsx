import { IonIcon } from "@ionic/react"
import "./styles/SignInButton.css"
import { logInOutline } from "ionicons/icons"

interface SignInButtonProps {
  onClick: () => void
}

function SignInButton({ onClick }: SignInButtonProps) {
  return (
    <button className="top-signin-btn" onClick={onClick}>
      <IonIcon icon={logInOutline} className="log-in-icon" />
      Sign in
    </button>
  )
}

export default SignInButton