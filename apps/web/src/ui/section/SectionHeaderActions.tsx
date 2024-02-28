import React from "react";
import { createPortal } from "react-dom";

type Props = {
    children: React.ReactNode;
}

export default class SectionHeaderActions extends React.Component<Props> {
    private el: HTMLDivElement;
    private portal: HTMLElement | null;

  constructor(props: Props) {
    super(props);
    this.portal = document.getElementById('section-header-actions');
    this.el = document.createElement('div');
  }
  componentDidMount() {
      if (this.portal) {
          this.portal.appendChild(this.el);
      }
  }
  componentWillUnmount() {
      if (this.portal) {
        const found = Array.from(this.portal.children).find(elem => this.el);
        if (found) {
            this.portal.removeChild(this.el);
        }
      }
  }
  render() {
    if (!this.portal) return;
    
    const found = Array.from(this.portal.children).find(elem => this.el);
    if (!found) {
        this.portal.appendChild(this.el);
    }

    return createPortal(
      this.props.children,
      this.el,
    );
  }
}