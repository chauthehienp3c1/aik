package com.fictionmart.payment;

import org.springframework.amqp.rabbit.annotation.Exchange;
import org.springframework.amqp.rabbit.annotation.Queue;
import org.springframework.amqp.rabbit.annotation.QueueBinding;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

@Component
public class AlertsBindingListener {
  @RabbitListener(bindings = @QueueBinding(
      value = @Queue("alerts.bound"),
      exchange = @Exchange("ops.alerts"),
      key = "alerts.bound"))
  public void onAlertBound(String payload) {}
}